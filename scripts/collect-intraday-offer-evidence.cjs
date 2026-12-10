"use strict";
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {readSnapshots,protectedWindow}=require("./challenger-pregame-snapshot.cjs");
const {LEAGUES,fetchLeague}=require("./collect-live-partner-nhl-nfl.cjs");
const {COLUMNS,offeredSides}=require("../src/partner-prizepicks-board.cjs");
const {readSource}=require("./underdog-native-morning.cjs");
const enc=x=>Buffer.from(JSON.stringify(x)+"\n"),dt=Date.parse;
const key=r=>JSON.stringify([r.platform,r.sport,r.offerId]);
function targets(snapshots,now){
 const out=new Map(),conflicts=new Set();
 for(const doc of snapshots){
  if(doc.kind!=="restricted_challenger_pregame_v1"||!Array.isArray(doc.rows))continue;
  for(const r of doc.rows){
   if(!r||!["NBA","NHL","NFL"].includes(r.sport)||typeof r.offerId!=="string"||!r.offerId||!Number.isFinite(r.line)||
    !(dt(r.asOf)<=dt(doc.readbackAt)&&dt(doc.readbackAt)<=now&&dt(doc.readbackAt)<dt(r.startAt)-900000&&dt(r.startAt)>now+900000&&dt(r.startAt)<=now+86400000)||
    !Object.values(r.pHigher??{}).some(p=>Number.isFinite(p)&&p>=0&&p<=1))continue;
   if(!((r.platform==="PrizePicks"&&r.tier==="goblin"&&r.sport!=="NBA")||(r.platform==="Underdog"&&r.tier==="native_variant")))continue;
   const k=key(r),prev=out.get(k);
   if(prev&&(prev.line!==r.line||dt(prev.startAt)!==dt(r.startAt)||prev.tier!==r.tier))conflicts.add(k);
   else if(!prev)out.set(k,r);
  }
 }
 return [...out].filter(([k])=>!conflicts.has(k)).map(([,r])=>r);
}
function partnerMatches(rows,candidates,at){
 const wanted=new Map(candidates.map(r=>[r.offerId,r])),matches=[],seen=new Set();
 for(const row of rows){
  if(!Array.isArray(row)||row.length!==COLUMNS.length)throw Error("partner_row_contract");
  const x=Object.fromEntries(COLUMNS.map((k,i)=>[k,row[i]])),r=wanted.get(x.projectionId);
  if(!r)continue;if(seen.has(x.projectionId))throw Error("partner_duplicate_offer");seen.add(x.projectionId);
  if(x.tier!=="goblin"||x.period!=="Full"||x.status!=="pre_game"||x.inGame!==false||x.isLive!==false||x.combo!==false||
   !offeredSides(x.tier,x.offeredWagerTypes).includes("Higher")||!(dt(x.lineUpdatedAt)<=dt(at))||
   dt(x.eventStartsAt)!==dt(r.startAt)||!(dt(x.eventStartsAt)>dt(at)+900000)||x.line!==r.line)continue;
  matches.push(x);
 }
 return matches;
}
function underdogMatches(groups,candidates,at){
 const matches=[];
 for(const r of candidates){
  const rows=(groups[r.sport]??[]).filter(x=>x.offerId===r.offerId);
  if(rows.length!==1)continue;const x=rows[0],n=x.native;
  if(!n||n.threshold!==r.line||dt(n.startAt)!==dt(r.startAt)||dt(n.startAt)<=dt(at)+900000||
   !Array.isArray(n.sides)||!n.sides.length)continue;
  // Source-local match only. Native variant does NOT prove easier tier, side, payout or app entitlement.
  matches.push({sport:r.sport,...x});
 }
 return matches;
}
async function run(a,{now=()=>Date.now(),snapshots=readSnapshots,pullPartner=fetchLeague,pullUnderdog=readSource}={}){
 const t=now(),{date,hour}=dayClock(t),out={kind:"intraday_free_source_evidence_v1",startedAt:new Date(t).toISOString(),date,hour,
  sourceRequests:0,paidRequests:0,rawRowsPublished:0,originalAppAvailabilityVerified:false,scopes:[]};
 // Separate lane, no capture-window traffic, one source claim per Pacific hour. No paid or duplicate pulls.
 const allowed=()=>{const n=now(),d=dayClock(n);return !protectedWindow(n)&&Number(d.hour)>=11&&d.date===date&&d.hour===hour;};
 if(!allowed())return {...out,status:"outside_intraday_window"};
 const queue=targets(await snapshots(a,date),t);
 const batches=[...LEAGUES.filter(l=>l.sport!=="NBA").map(l=>({name:"prizepicks-"+l.sport,c:queue.filter(r=>r.platform==="PrizePicks"&&r.sport===l.sport),
  fetch:async(c)=>{const x=await pullPartner(l,{maxAttempts:1});return {at:x.receivedAt,source:"partner-api.prizepicks.com",rows:partnerMatches(x.rows,c,x.receivedAt),sourceRows:x.rows.length};}})),
  {name:"underdog-native",c:queue.filter(r=>r.platform==="Underdog"),fetch:async(c)=>{const x=await pullUnderdog();return {at:x.at,source:"api.underdogfantasy.com",sourceDigest:x.sourceDigest,rows:underdogMatches(x.decoded.groups,c,x.at),sourceRows:x.decoded.sourceRows};}}];
 for(const b of batches){
  if(!b.c.length)continue;
  const prefix=["morning","intraday-free-v1",date,hour,b.name].join("/");
  try{
   if(!allowed())break;
   const claim=enc({kind:"intraday_free_claim_v1",at:new Date(now()).toISOString(),scope:b.name});
   if(!await a.putIfAbsent(prefix+"/claim.json",claim)){out.scopes.push({scope:b.name,status:"already_claimed"});continue;}
   if(!(await a.read(prefix+"/claim.json")).equals(claim)||!allowed())throw Error("claim_unverified");
   const started=now();out.sourceRequests++;
   const result=await b.fetch(b.c),observed=dt(result.at);
   if(!allowed()||!(observed>=started&&observed<=now()&&now()-observed<=120000))throw Error("source_clock_unverified");
   const body=enc({kind:"restricted_intraday_source_match_v1",...result,scope:b.name,appAvailabilityVerified:false,independentIdentityReverified:false,approvalEligible:false});
   const digest=await immutable(a,prefix+"/evidence-"+sha(body)+".json",body);
   await immutable(a,prefix+"/receipt.json",enc({kind:"intraday_free_readback_v1",digest,observedAt:result.at,readbackAt:new Date(now()).toISOString(),matched:result.rows.length}));
   out.scopes.push({scope:b.name,status:"source_local_matches_readback",targets:b.c.length,matched:result.rows.length,sourceRows:result.sourceRows});
  }catch{out.scopes.push({scope:b.name,status:"source_or_archive_unverified"});}
 }
 return {...out,status:out.scopes.some(x=>x.status==="source_or_archive_unverified")?"partial_failure":queue.length?"intraday_checked":"no_open_candidates",queued:queue.length};
}
if(require.main===module){
 if(process.env.GITHUB_REF!=="refs/heads/main"||process.env.GITHUB_RUN_ATTEMPT!=="1"||!["schedule","workflow_dispatch"].includes(process.env.GITHUB_EVENT_NAME)){
  console.log(JSON.stringify({status:"unauthorized_trigger",paidRequests:0}));
 }else run(archiveFrom(process.env)).then(x=>{console.log(JSON.stringify(x));if(x.status==="partial_failure")process.exitCode=1;}).catch(()=>{console.error("intraday_evidence_unverified");process.exitCode=1;});
}
module.exports={targets,partnerMatches,underdogMatches,run};
