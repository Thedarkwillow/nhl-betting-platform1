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
 const p=JSON.parse(raw.toString()),events=[],failures=[],docs=[];
 for(const e of p.events??[]){
  if(e.sport!=="NBA")continue;
  try{
   const root=base+"/NBA/"+e.eventId,b=await a.read(root+".json"),rc=JSON.parse(await a.read(root+"-receipt.json"));
   if(sha(b)!==e.sha256||rc.sha256!==e.sha256||rc.eventId!==e.eventId)throw Error("digest");
   docs.push(JSON.parse(b.toString()));
   events.push({sport:"NBA",eventId:e.eventId,sha256:e.sha256,archiveReadbackVerified:true,rows:rc.rows,runId:e.runId,observedAt:e.observedAt,readbackAt:e.readbackAt,scheduledCaptureVerified:e.scheduledCaptureVerified===true});
  }catch{failures.push("archive_not_verified");}
 }
 return {status:"ok",report:p,events,failures,docs,reportNbaEvents:(p.events??[]).filter(e=>e.sport==="NBA").length,unarchivedByReason:(p.events??[]).filter(e=>e.sport==="NBA"&&!e.archiveReadbackVerified).reduce((o,e)=>{const k=/^[a-z_]{1,60}$/.test(e.status??"")?e.status:"unknown";o[k]=(o[k]??0)+1;return o;},{})};
}
// Counts-only explanation of why archived events do or do not find independent identity at a clock.
async function probe(docs,identityAt,at){
 const r=await identityAt(at),nba=(r.events??[]).filter(e=>e.sport==="NBA");
 const near=d=>nba.filter(e=>Math.abs(dt(e.startAt)-dt(d.event.commence_time))<=30*60000);
 const alias=(t,n)=>[t.code,...(t.aliases??[])].some(x=>String(x).toLowerCase().replace(/[^a-z0-9]/g,"")===String(n).toLowerCase().replace(/[^a-z0-9]/g,""));
 return {...(r.diagnostics?{localEvents:r.diagnostics.localEvents,archiveStatus:r.diagnostics.archiveStatus,archiveEvents:r.diagnostics.archiveEvents}:{}),
  nbaIdentityEvents:nba.length,archivedEvents:docs.length,
  withSameStartWithin30m:docs.filter(d=>near(d).length>0).length,
  withDirectedTeamNameMatch:docs.filter(d=>near(d).some(e=>e.teams.some(t=>t.homeAway==="home"&&alias(t,d.event.home_team))&&e.teams.some(t=>t.homeAway==="away"&&alias(t,d.event.away_team)))).length,
  withTwoIdentityProofs:docs.filter(d=>near(d).some(e=>Array.isArray(e.identityProofs)&&e.identityProofs.length>=2)).length};
}
// Counts-only classification of source players that no verified roster entry matches exactly. No names leave this function.
function rosterGap(docs,events){
 const nm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,""),tok=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N} ]/gu,"").split(/\s+/).filter(t=>t&&!["jr","sr","ii","iii","iv","v"].includes(t));
 const out={distinctUnmatchedPlayers:0,unmatchedRows:0,sameLastNameAndInitialInRoster:0,onlyLastNameInRoster:0,noSimilarRosterEntry:0,rosterEntriesPerEventMin:null,rosterEntriesPerEventMax:null,docsWithoutIdentityEvent:0,aliasCandidatePairs:[]};
 for(const d of docs){
  const ev=events.find(e=>Math.abs(dt(e.startAt)-dt(d.event.commence_time))<=30*60000);
  if(!ev){out.docsWithoutIdentityEvent++;continue;}
  const roster=ev.roster??[],names=new Set(roster.map(p=>nm(p.name)));
  out.rosterEntriesPerEventMin=Math.min(out.rosterEntriesPerEventMin??1e9,roster.length);out.rosterEntriesPerEventMax=Math.max(out.rosterEntriesPerEventMax??0,roster.length);
  const rows=(d.rows??[]).filter(r=>r.player&&!names.has(nm(r.player))),seen=new Map();
  for(const r of rows){const k=nm(r.player);if(!seen.has(k))seen.set(k,{n:0,t:tok(r.player),name:String(r.player)});seen.get(k).n++;}
  for(const [,v] of seen){out.distinctUnmatchedPlayers++;out.unmatchedRows+=v.n;const last=v.t[v.t.length-1]??"",first=(v.t[0]??"")[0]??"";
   const sameLast=roster.map(p=>tok(p.name)).filter(t=>t[t.length-1]===last||t.includes(last));
   if(sameLast.some(t=>(t[0]??"")[0]===first)){out.sameLastNameAndInitialInRoster++;const rn=roster.filter(p=>{const t=tok(p.name);return (t[t.length-1]===last||t.includes(last))&&(t[0]??"")[0]===first;}).map(p=>p.name),key=v.name+"|"+rn.join("/");if(out.aliasCandidatePairs.length<6&&!out.aliasCandidatePairs.some(x=>x.key===key))out.aliasCandidatePairs.push({key,sourceName:v.name,rosterNames:rn,rosterIds:roster.filter(p=>rn.includes(p.name)).map(p=>String(p.playerId)),rows:v.n});}else if(sameLast.length)out.onlyLastNameInRoster++;else out.noSimilarRosterEntry++;}
 }
 return out;
}
async function replaySlot(a,{date,slot,lane="odds-dfs-scheduled",later=async()=>[],original,prior,identityAt,docsFor,now=()=>new Date().toISOString()}={}){
 const m=await manifest(a,date,slot,lane);
 if(m.status!=="ok"||!m.events.length)return {date,slot,lane,status:m.status==="ok"?"no_verified_nba_events":m.status,archiveFailures:m.failures?.length??0,providerRequests:0,paidCredits:0};
 const report={...m.report,events:m.events,date,targetSlot:slot,archiveLane:lane};
 const cutoff=now(),laterEvents=await later(cutoff);
 const common={prior,identityCutoff:cutoff,prospective:null,...(original?{identities:async at=>original(at)}:{})};
 const A=await integrate(report,a,{...common,laterEvents:[]});
 const B=await integrate(report,a,{...common,laterEvents});
 const a1=tally(A),b1=tally(B);
 return {date,slot,lane,status:"nba_archive_replay_verified",sourceRun:m.report.sourceRun??null,verifiedArchives:m.events.length,reportNbaEvents:m.reportNbaEvents,unarchivedByReason:m.unarchivedByReason,archiveFailures:m.failures.length,
  sourceRows:b1.sourceRows,originalClock:a1,repaired:b1,
  rosterGap:rosterGap(m.docs,laterEvents),
  resolvedByRepair:Math.max(0,a1.identityUnmatchedRows-b1.identityUnmatchedRows),remainingIdentityUnmatched:b1.identityUnmatchedRows,
  ...(identityAt?{probe:{atCapture:await probe(m.docs,identityAt,m.events[0].observedAt),atReplay:await probe(m.docs,identityAt,cutoff)}}:{}),
  providerRequests:0,paidCredits:0,rawRowsPublished:0,prospectiveFreeze:false,modelApproved:false};
}
if(require.main===module)(async()=>{
 const a=archiveFrom(process.env),date=process.env.REPLAY_DATE||"2026-12-05",slots=(process.env.REPLAY_SLOTS||"06,09").split(","),asOf=process.env.REPLAY_AS_OF||"";
 if(asOf&&(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(asOf)||Date.parse(asOf)>Date.now()))throw Error("invalid_input");
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!slots.every(s=>/^\d\d$/.test(s)))throw Error("invalid_input");
 const {asOfIdentity}=require("./current-independent-identity.cjs"),ROOT=require("./build-current-prop-nfl-rush-context.cjs").ROOT,{build}=require("./build-current-prop-identity-context.cjs");
 const {load}=require("./dfs-research-history.cjs");
 const local=at=>build(ROOT,at,{sport:"NBA"}).events;
 const out=[];
 for(const slot of slots)out.push(await replaySlot(a,{date,slot,...(asOf?{now:()=>asOf}:{}),later:async at=>(await asOfIdentity(a,at,{local:()=>local(at)})).events.filter(x=>x.sport==="NBA"),
  identityAt:at=>asOfIdentity(a,at,{local:()=>local(at)}),
  prior:(at,sport)=>{try{return load(ROOT,at,sport);}catch{return [];}}}));
 console.log(JSON.stringify({kind:"nba_odds_archive_replay_v1",date,slots:out}));
})().catch(()=>{console.log(JSON.stringify({status:"nba_archive_replay_stopped_safely",paidCredits:0}));process.exitCode=1;});
module.exports={replaySlot,manifest,tally,rosterGap};
