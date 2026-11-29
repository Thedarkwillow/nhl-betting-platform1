"use strict";
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {TITLES}=require("../src/esports-research-v1.cjs");
const {esports,terms}=require("../assets/current-prop-native-history.js");
const sha=b=>createHash("sha256").update(b).digest("hex");
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const utc=x=>typeof x==="string"&&/Z$/.test(x)&&Number.isFinite(Date.parse(x));
const byTitle={CS2:["ektarr","opencs2"],VALORANT:["vct-reference","riot-grid"],
 DOTA2:["opendota"],LOL:["chaincc","oracles-elixir","riot-grid"],COD:["cod-wiki"]};
const url=x=>{try{const y=new URL(x);return y.protocol==="https:"&&!y.username&&!y.password&&!y.search&&!y.hash;}catch{return false;}};
function review(v,at){
 return esports.has(v?.sport)&&byTitle[v.sport].includes(v.provider)&&hash(v.packetSha256)&&
  ["approved_public_card_history","authorized_restricted_research"].includes(v.permission)&&
  hash(v.permissionEvidenceSha256)&&hash(v.identityReviewSha256)&&url(v.sourceUrl)&&
  utc(v.reviewedAt)&&Date.parse(v.reviewedAt)<=Date.parse(at);
}
function normalized(doc,sport,at){
 if(doc?.kind!=="current_prop_native_history_v1"||doc.sport!==sport||!Array.isArray(doc.rows)||doc.rows.length<1||doc.rows.length>60000)
  throw Error("invalid_packet");
 const seen=new Set();
 for(const r of doc.rows){
  if(!TITLES[sport]?.stats.includes(r?.market)||!utc(r?.eventAt)||!utc(r.availableAt)||!(Date.parse(r.eventAt)<Date.parse(r.availableAt)&&Date.parse(r.availableAt)<=Date.parse(at)))throw Error("invalid_history_clock");
  // Match using the same contract the card uses, then reject stale, duplicate,
  // tentative or mismatched provider records instead of publishing a partial file.
  const sample=terms({kind:doc.kind,sport,rows:[r]},sport,[{...r,observedAt:at}]);
  const k=JSON.stringify([r.playerId,r.eventId,r.market,r.period,r.rulesId,r.segment.kind,r.segment.ordinalScope,r.segment.map??null,r.segment.mode??null,r.segment.edition??null]);
  if(sample.length!==1||seen.has(k))throw Error("invalid_history_row");
  seen.add(k);
 }
 return {kind:doc.kind,sport,rows:doc.rows.map(r=>({
  sport,source:r.source,playerId:r.playerId,eventId:r.eventId,opponent:r.opponent,season:r.season,
  market:r.market,period:r.period,rulesId:r.rulesId,
  segment:{id:r.segment.id,kind:r.segment.kind,ordinalScope:r.segment.ordinalScope,
   ...(r.segment.map?{map:r.segment.map}:{}),...(r.segment.mode?{mode:r.segment.mode}:{}),...(r.segment.edition?{edition:r.segment.edition}:{})},
  eventAt:r.eventAt,availableAt:r.availableAt,finalVerified:true,evidenceSha256:r.evidenceSha256,value:r.value,
  ...(r.workload&&typeof r.workload.metric==="string"&&typeof r.workload.unit==="string"&&Number.isFinite(r.workload.value)&&r.workload.value>=0?{workload:{metric:r.workload.metric,value:r.workload.value,unit:r.workload.unit}}:{})
 }))};
}
function archiveEvidence(root){
 const base="research/pickfinder-public-identity-v1/";
 const archive=(directory,kind)=>{
  const d=path.join(root,base,directory);
  return fs.readdirSync(d).flatMap(f=>{
   if(!/^[a-f0-9]{64}\.json$/.test(f))return [];
   const b=fs.readFileSync(path.join(d,f));
   if(sha(b)!==f.slice(0,-5))throw Error("historical_digest_mismatch");
   const doc=JSON.parse(b);
   return doc.kind===kind?[doc]:[];
  });
 };
 const dota=archive("dota-match-receipts","opendota_index_detail_reconciliation_v1");
 const games=new Set();
 for(const d of dota)for(const x of d.finals??[]){
  const g=x.game;
  if(g?.provider==="opendota"&&g.providerReportedFinal===true&&/^\d+$/.test(g.providerGameId)&&
    hash(x.sourceDigest)&&x.playerCount===10&&Date.parse(g.startAt)<Date.parse(g.endAt)&&
    Date.parse(g.endAt)<=Date.parse(x.observedAt)&&Date.parse(x.observedAt)<=Date.parse(d.observedAt))games.add(g.providerGameId);
 }
 const valorant=archive("valorant-map-finals","pickfinder_independent_valorant_finals_v1");
 const maps=new Map();
 for(const d of valorant)for(const s of d.series??[]){
  if(!hash(s.responseSha256)||!/^https:\/\/www\.vlr\.gg\/\d+\//.test(s.resultUrl??"")||
    !(Date.parse(s.listedStartAt)<Date.parse(d.observedAt)))continue;
  for(const m of s.maps??[]){
   if(!/^\d+$/.test(m.mapId??"")||Object.keys(m.players??{}).length!==10||m.teamRounds?.length!==2||
    !m.teamRounds.every(x=>Number.isSafeInteger(x)&&x>=0)||Math.max(...m.teamRounds)<13||
    Math.abs(m.teamRounds[0]-m.teamRounds[1])<2||!Object.values(m.players).every(p=>["kills","deaths","assists"].every(k=>Number.isSafeInteger(p[k])&&p[k]>=0)))continue;
   maps.set(m.mapId,10);
  }
 }
 return [{title:"DOTA2",archivedFinalScopes:games.size,archiveScope:"completed_game_receipts_no_map_ordinal"},
  {title:"VALORANT",archivedFinalScopes:maps.size,archiveScope:"historical_completed_maps",verifiedResultRows:[...maps.values()].reduce((a,b)=>a+b,0)}];
}
async function stage({manifest,at,load,write,evidence=[]}){
 if(manifest?.kind!=="esports_card_history_release_manifest_v1"||!Array.isArray(manifest.entries)||manifest.entries.length>5)throw Error("invalid_manifest");
 if(!utc(at)||!manifest.entries.every(v=>review(v,at))||new Set(manifest.entries.map(v=>v.sport)).size!==manifest.entries.length)
  throw Error("invalid_release_review");
 const results=[];
 for(const sport of esports){
  const v=manifest.entries.find(x=>x.sport===sport), historical=evidence.find(x=>x.title===sport);
  const base={sport,historicalReplayRows:Number.isSafeInteger(historical?.verifiedResultRows)?historical.verifiedResultRows:null,
   archivedFinalScopes:historical?.archivedFinalScopes??null,archiveScope:historical?.archiveScope??historical?.scope??null,
   publicRows:0,appOfferVerified:false};
  if(!v){results.push({...base,status:"awaiting_reviewed_source_packet"});continue;}
  if(v.permission!=="approved_public_card_history"){results.push({...base,status:"restricted_research_only"});continue;}
  try{
   const raw=await load("morning/esports-card-history/"+sport+"/"+v.packetSha256+".json");
   if(!Buffer.isBuffer(raw)||raw.length>20e6||sha(raw)!==v.packetSha256)throw Error("packet_digest_mismatch");
   const doc=normalized(JSON.parse(raw),sport,v.reviewedAt);
   await write("current-prop-native-"+sport.toLowerCase()+".json",JSON.stringify(doc)+"\n");
   results.push({...base,status:"published",publicRows:doc.rows.length,source:v.provider});
  }catch{results.push({...base,status:"reviewed_packet_unavailable_or_invalid"});}
 }
 return {kind:"esports_card_history_status_v1",generatedAt:at,results,paidRequests:0};
}
if(require.main===module)(async()=>{
 const manifest=require("../config/esports/current-card-history.json");
 const evidence=[...require("../research/independent-native/esports-hosted-replays.json"),...archiveEvidence(path.resolve(__dirname,".."))];
 let archive;
 const dest=process.argv[2],write=(p,data)=>fs.writeFileSync(path.join(dest,p),data,{flag:"wx"});
 const report=await stage({manifest,evidence,at:new Date().toISOString(),write,
  load:k=>(archive??=archiveFrom(process.env)).read(k)});
 write("esports-card-history-status.json",JSON.stringify(report)+"\n");console.log(JSON.stringify(report));
})().catch(()=>{console.error("Esports history publication proof invalid");process.exitCode=1;});
module.exports={stage,normalized,archiveEvidence};
