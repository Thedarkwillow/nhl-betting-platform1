"use strict";
const {createHash}=require("node:crypto");
const fs=require("node:fs");
const {makeArchive}=require("../src/morning-r2-archive.cjs");
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const {prepareIdentities,nflScope}=require("../assets/current-prop-research.js");
const {classify}=require("../src/operator-prop-research-scope.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {build}=require("./build-current-prop-identity-context.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex");
const stamp=x=>typeof x==="string"?Date.parse(x):NaN;
const token=x=>typeof x==="string"&&/^[a-zA-Z0-9_.:-]{1,160}$/.test(x);
const sports=new Set(["NBA","NHL","NFL","CS2","VALORANT","DOTA2","LOL","COD"]);
const validTime=x=>typeof x==="string"&&/Z$/.test(x)&&Number.isFinite(stamp(x));
function archiveFrom(env){
 return makeArchive({account:env.MORNING_R2_ACCOUNT_ID,bucket:env.MORNING_R2_BUCKET,
  access:env.MORNING_R2_ACCESS_KEY_ID,secret:env.MORNING_R2_SECRET_ACCESS_KEY});
}
async function immutable(archive,key,bytes){
 // An existing identical derivative is a verified idempotent replay. Never overwrite.
 await archive.putIfAbsent(key,bytes);
 const got=await archive.read(key);
 if(!Buffer.isBuffer(got)||!bytes.equals(got))throw Error("immutable_readback_mismatch");
 return sha(bytes);
}
function rosterJoin(sport,offers,identityEvents,at){
 const matches=prepareIdentities({identityEvents,offers:offers.map(x=>x.identity??{})},at), counts={},resolved=[];
 const forward=new Map(),reverse=new Map();
 function add(m,k,v){if(!m.has(k))m.set(k,new Set());m.get(k).add(v);}
 for(const [i,m] of matches.entries()){
  const r=offers[i];if(!r.identity||!m.evidence)continue;
  add(forward,r.providerPlayerId,m.offer.playerId);
  add(reverse,JSON.stringify([m.offer.eventId,m.offer.playerId]),r.providerPlayerId);
 }
 for(const [i,r] of offers.entries()){
  const m=matches[i],o=m.offer,k=JSON.stringify([o?.eventId,o?.playerId]);
  const conflict=m.evidence&&(forward.get(r.providerPlayerId)?.size!==1||reverse.get(k)?.size!==1);
  const status=!r.identity?"incomplete_source_identity":conflict?"conflicting_provider_identity":m.evidence?"research_roster_match":m.status;
  counts[status]=(counts[status]??0)+1;
  if(status==="research_roster_match")resolved.push({offerId:r.offerId,providerPlayerId:r.providerPlayerId,providerEventId:r.providerEventId,
   playerId:o.playerId,eventId:o.eventId,team:o.team,opponent:o.opponent,observedAt:o.observedAt,
   // Present only when the scheduled start replaced a later listed one (NBA, 10 minutes).
   ...(o.listedStartAt?{startAt:o.startAt,listedStartAt:o.listedStartAt}:{}),
   identityEvidence:m.evidence,scope:r.scope??null});
 }
 return {sport,sourceRows:offers.length,matchedRows:resolved.length,counts,resolved,researchOnly:true,appAvailabilityVerified:false};
}
const label=x=>typeof x==="string"&&x.trim()===x&&x.length>0&&x.length<=160?x:null;
function labelFrom(...values){
 const out=new Set(values.filter(v=>v!=null).map(label));
 return out.size===1?out.values().next().value:null;
}
function providerRow(platform,sport,r,at){
 const player=r?.player,event=r?.event;
 const one=(values)=>labelFrom(...values.map(x=>typeof x==="object"?x?.abbreviation??x?.code??x?.name:x));
 const name=labelFrom(player?.name,player?.full_name);
 const team=one([player?.team,player?.team_abbreviation,player?.team_code]);
 const explicit=one([player?.opponent,r?.opponent,r?.opponent_abbreviation,event?.opponent]);
 const home=one([event?.home_team,event?.home_team_abbreviation,event?.home_team_code]);
 const away=one([event?.away_team,event?.away_team_abbreviation,event?.away_team_code]);
 const paired=home&&away&&home!==away?(team===home?away:team===away?home:null):null;
 const opponent=explicit&&paired&&explicit!==paired?null:explicit??paired;
 const start=event?.starts_at, observed=r?.observed_at;
 const n=r?.participant_count??r?.market?.participant_count??(Array.isArray(r?.participants)?r.participants.length:1);
 const oid=platform==="Underdog"?r?.line_id:r?.source_projection_id;
 if(!token(oid)||!token(player?.id)||!token(event?.id)||n!==1||!name||!team||!opponent||
  !validTime(start)||!validTime(observed)||!(stamp(observed)<=stamp(at)&&stamp(at)<stamp(start)))return {};
 const scope=classify({platform,sport,market:r.market?.stat,period:r.market?.period,participantCount:n});
 return {offerId:oid,providerPlayerId:player.id,providerEventId:event.id,
  identity:{sport,player:name,team,opponent,startAt:start,observedAt:observed,jersey:player.jersey_number??undefined,
   position:player.position??undefined},
  scope:scope.status==="mapped_scope"?{market:scope.market,period:scope.segment,
   nativeNFLHistoryAvailable:!!nflScope({sport,market:scope.market,period:scope.segment})}:null};
}
function receiptKey(p,t,a){
 if(!["PrizePicks","Underdog"].includes(p)||!["NBA","NHL","NFL"].includes(a?.league)||
  a.kind!=="public_morning_archive_readback_v1"||a.platform!==p||a.date!==t.date||a.slot!==t.slot||
  a.archiveReadbackVerified!==true||a.rawRowsPublished!==0||!/^[a-f0-9]{64}$/.test(a.sha256)||
  !Number.isSafeInteger(a.offers)||a.offers<0||
  ![a.firstReadAt,a.lastReadAt,a.archiveReadbackAt].every(s=>sameSlot(s,t.date,t.slot))||
  !(stamp(a.firstReadAt)<=stamp(a.lastReadAt)&&stamp(a.lastReadAt)<=stamp(a.archiveReadbackAt)))return null;
 return ["morning",t.date,t.slot,p.toLowerCase(),a.league+".json"].join("/");
}
async function joinReport(report,archive,context=at=>build(ROOT,at).events){
 const t=report?.timing;
 if(report?.kind!=="public_morning_readiness_v1"||t?.status!=="started_in_slot"||t.sameWindow!==true||
  !/^\d{4}-\d\d-\d\d$/.test(t.date)||!["06","09"].includes(t.slot))return {status:"not_a_scheduled_capture",results:[]};
 const results=[],cache=new Map();
 for(const p of report.capture?.platforms??[])for(const a of p.archiveReceipts??[]){
  const key=receiptKey(p.platform,t,a);
  if(!key)continue;
  const base={platform:p.platform,sport:a.league,sourceDigest:a.sha256};
  try{
   const bytes=await archive.read(key);
   if(!Buffer.isBuffer(bytes)||sha(bytes)!==a.sha256)throw Error("source_digest_mismatch");
   const d=JSON.parse(bytes);
   if(d.kind!=="public_morning_restricted_board_v1"||d.platform!==p.platform||d.league!==a.league||
    d.date!==t.date||d.slot!==t.slot||d.firstReadAt!==a.firstReadAt||d.lastReadAt!==a.lastReadAt||
    d.sourceObservedAt!==a.sourceObservedAt||!validTime(d.sourceObservedAt)||stamp(d.sourceObservedAt)>stamp(d.firstReadAt)||
    !Array.isArray(d.rows)||d.rows.length!==a.offers)throw Error("source_contract_mismatch");
   const at=d.sourceObservedAt;
   if(!cache.has(at))cache.set(at,context(at));
   const {resolved,...summary}=rosterJoin(d.league,d.rows.map(r=>providerRow(p.platform,d.league,r,at)),cache.get(at),at);
   const out=Buffer.from(JSON.stringify({kind:"restricted_morning_roster_join_v1",...base,at,...summary,rows:resolved})+"\n");
   const derivative=key.replace(/\.json$/,"-research-identity-"+sha(out)+".json");
   const derivativeDigest=await immutable(archive,derivative,out);
   results.push({...base,...summary,status:"verified_research_join_archive",derivativeDigest});
  }catch{results.push({...base,status:"research_join_unverified"});}
 }
 return {status:results.length?"scheduled_research_joins_evaluated":"no_verified_scheduled_boards",results,rawRowsPublished:0};
}
if(require.main===module)(async()=>{
 const f=process.argv[2],report=JSON.parse(fs.readFileSync(f));
 if(report.timing?.sameWindow!==true||!report.capture?.platforms?.some(p=>p.archiveReceipts?.length))return;
 const researchJoins=await joinReport(report,archiveFrom(process.env));
 fs.writeFileSync(f+".with-joins",JSON.stringify({...report,researchJoins})+"\n",{flag:"wx",mode:0o600});
 fs.renameSync(f+".with-joins",f);
 console.log(JSON.stringify(researchJoins));
})().catch(()=>{console.error("Research derivative unavailable; preserving original board receipt.");process.exitCode=1;});
module.exports={archiveFrom,immutable,rosterJoin,providerRow,joinReport,sports,stamp,token,sha};
