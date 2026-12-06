"use strict";
// Zero-credit, archive-only replay of exact scheduled Odds API NBA captures through the repaired identity pipeline.
// Reads the original run receipt and per-event archives from restricted R2, verifies digests, then re-evaluates:
//   pass A = original-clock identity only, pass B = repaired pipeline with later independently verified identity.
// Counts only. No provider requests, no paid credits, no prospective freeze (replays are never prospective).
const {archiveFrom,sha}=require("./morning-board-identity-join.cjs");
const {integrate}=require("./odds-dfs-model-input.cjs");
const dt=Date.parse;
const IDENTITY=["independent_event_not_matched","independent_player_not_matched"];
function tally(r){
 const out={events:0,matchedEvents:0,sourceRows:0,researchRows:0,excluded:{}};
 for(const e of r.events){out.events++;out.matchedEvents+=Number(e.eventMatched===true);out.sourceRows+=e.sourceRows??0;out.researchRows+=e.researchRows??0;
  for(const [k,n] of Object.entries(e.excluded??{}))if(Number.isFinite(n)&&/^[a-z_]+$/.test(k))out.excluded[k]=(out.excluded[k]??0)+n;}
 out.identityUnmatchedRows=IDENTITY.reduce((n,k)=>n+(out.excluded[k]??0),0);
 return out;
}
async function manifest(a,date,slot,lane){
 const base=["morning",date,slot,lane].join("/"),raw=await a.read(base+"/run-receipt.json",{missingOk:true});
 if(!raw)return {status:"run_receipt_missing",events:[]};
 const p=JSON.parse(raw.toString()),events=[],failures=[];
 for(const e of p.events??[]){
  if(e.sport!=="NBA")continue;
  try{
   const root=base+"/NBA/"+e.eventId,b=await a.read(root+".json"),rc=JSON.parse(await a.read(root+"-receipt.json"));
   if(sha(b)!==e.sha256||rc.sha256!==e.sha256||rc.eventId!==e.eventId)throw Error("digest");
   events.push({sport:"NBA",eventId:e.eventId,sha256:e.sha256,archiveReadbackVerified:true,rows:rc.rows,runId:e.runId,observedAt:e.observedAt,readbackAt:e.readbackAt,scheduledCaptureVerified:e.scheduledCaptureVerified===true});
  }catch{failures.push("archive_not_verified");}
 }
 return {status:"ok",report:p,events,failures};
}
async function replaySlot(a,{date,slot,lane="odds-dfs-scheduled",later=async()=>[],original,prior,now=()=>new Date().toISOString()}={}){
 const m=await manifest(a,date,slot,lane);
 if(m.status!=="ok"||!m.events.length)return {date,slot,lane,status:m.status==="ok"?"no_verified_nba_events":m.status,archiveFailures:m.failures?.length??0,providerRequests:0,paidCredits:0};
 const report={...m.report,events:m.events,date,targetSlot:slot,archiveLane:lane};
 const cutoff=now(),laterEvents=await later(cutoff);
 const common={prior,identityCutoff:cutoff,prospective:null,...(original?{identities:async at=>original(at)}:{})};
 const A=await integrate(report,a,{...common,laterEvents:[]});
 const B=await integrate(report,a,{...common,laterEvents});
 const a1=tally(A),b1=tally(B);
 return {date,slot,lane,status:"nba_archive_replay_verified",sourceRun:m.report.sourceRun??null,verifiedArchives:m.events.length,archiveFailures:m.failures.length,
  sourceRows:b1.sourceRows,originalClock:a1,repaired:b1,
  resolvedByRepair:Math.max(0,a1.identityUnmatchedRows-b1.identityUnmatchedRows),remainingIdentityUnmatched:b1.identityUnmatchedRows,
  providerRequests:0,paidCredits:0,rawRowsPublished:0,prospectiveFreeze:false,modelApproved:false};
}
if(require.main===module)(async()=>{
 const a=archiveFrom(process.env),date=process.env.REPLAY_DATE||"2026-12-05",slots=(process.env.REPLAY_SLOTS||"06,09").split(",");
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!slots.every(s=>/^\d\d$/.test(s)))throw Error("invalid_input");
 const {asOfIdentity}=require("./current-independent-identity.cjs"),ROOT=require("./build-current-prop-nfl-rush-context.cjs").ROOT,{build}=require("./build-current-prop-identity-context.cjs");
 const {load}=require("./dfs-research-history.cjs");
 const local=at=>build(ROOT,at,{sport:"NBA"}).events;
 const out=[];
 for(const slot of slots)out.push(await replaySlot(a,{date,slot,later:async at=>(await asOfIdentity(a,at,{local:()=>local(at)})).events.filter(x=>x.sport==="NBA"),
  prior:(at,sport)=>{try{return load(ROOT,at,sport);}catch{return [];}}}));
 console.log(JSON.stringify({kind:"nba_odds_archive_replay_v1",date,slots:out}));
})().catch(()=>{console.log(JSON.stringify({status:"nba_archive_replay_stopped_safely",paidCredits:0}));process.exitCode=1;});
module.exports={replaySlot,manifest,tally};
