"use strict";
// Runs challenger v4 against frozen v1, v2 and v3 on the same graded forecasts and archived finals. NBA context comes
// from the restricted reconciled ESPN game archive (read only; no network requests).
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {readGrades,finalsAsOfEachFreeze,attachSpecialTeams}=require("./evaluate-model-challengers.cjs");
const {history}=require("./morning-paper-research.cjs");
const {evaluateV4,validatePublic,V4_FILES}=require("../src/challenger-v4-evaluation.cjs");
const {buildNbaContext}=require("../src/nba-context-v4.cjs");
const {phaseOptions}=require("../src/challenger-split-parts.cjs");
const {withAblationGroups,shareGroups}=require("../src/ablation-skip.cjs");
const {withReuse}=require("../src/evaluation-reuse.cjs");
const ESPN="morning/nba-espn-history-v1";
const revision=(root=path.join(__dirname,".."))=>require("node:crypto").createHash("sha256").update(Buffer.concat(V4_FILES.map(f=>fs.readFileSync(path.join(root,f))))).digest("hex").slice(0,16);
async function pool(items,n,fn){let i=0;await Promise.all(Array.from({length:n},async()=>{while(i<items.length)await fn(items[i++]);}));}
async function espnDocs(a,gameIds){
 const docs=[],rep={candidates:gameIds.length,archived:0,unreadable:0};
 await pool(gameIds,16,async id=>{const mk=await a.read(ESPN+"/done/"+id+".json",{missingOk:true});if(!mk)return;
  try{const k=JSON.parse(mk.toString()).key;const b=k&&await a.read(k,{missingOk:true});if(!b){rep.unreadable++;return;}docs.push(JSON.parse(b.toString()));rep.archived++;}catch{rep.unreadable++;}});
 return {docs,rep};
}
// Stage timings (seconds and row counts only) on stderr, so a slow run shows where its time went.
const stage=(name,t0,extra={})=>{if(!process.env.NODE_TEST_CONTEXT)console.error(JSON.stringify({stage:name,seconds:Math.round((Date.now()-t0)/1000),...extra}));return Date.now();};
// Every archive and provider read of the report. Returned values are plain data, so the parallel jobs can compare them
// by digest (scripts/challenger-split-report.cjs). Only standard-tier grades are scored (challenger v2 buildRows), so
// the other tiers are dropped once the freeze clocks for the finals have been taken from all rows.
async function loadInputs(a,{now=()=>new Date(),lookbackDays=45,root=path.join(__dirname,"..")}={}){
 const t=Date.parse(now().toISOString()),at=new Date(t).toISOString();let t0=Date.now();
 const {grades,docs}=await readGrades(a,t,lookbackDays);if(!docs)throw Error("no_settlement_archive");t0=stage("read_grades",t0,{grades:grades.length,docs});
 const finals=finalsAsOfEachFreeze(root,grades,at,history);t0=stage("finals",t0,{finals:finals.length});await attachSpecialTeams(a,finals,at);t0=stage("special_teams",t0);
 // Sorted so the document order does not depend on which archive read finished first.
 const ids=[...new Set(finals.filter(v=>v.sport==="NBA").map(v=>String(v.eventId)))].sort();
 const {docs:espn,rep}=await espnDocs(a,ids);espn.sort((x,y)=>String(x?.gameId).localeCompare(String(y?.gameId)));t0=stage("nba_archive",t0,{games:ids.length});
 // NFL snap counts and rosters (nflverse public release files on GitHub) for the seasons in the finals.
 let nflSnaps=null,nflRosters=null;const nflRep={seasons:[],requests:0};
 try{const {csv}=require("./resolve-pending-participation.cjs"),seasons=[...new Set(finals.filter(v=>v.sport==="NFL").map(v=>/^(\d{4})_/.exec(String(v.eventId))?.[1]).filter(Boolean))].sort().slice(-4);
  const snaps=[],ros=[];for(const y of seasons){for(const [f,into] of [["snap_counts/snap_counts_"+y+".csv",snaps],["weekly_rosters/roster_weekly_"+y+".csv",ros]]){nflRep.requests++;
   const r=await fetch("https://github.com/nflverse/nflverse-data/releases/download/"+f,{signal:AbortSignal.timeout(60000)});if(r.status===200)for(const x of csv(Buffer.from(await r.arrayBuffer()).toString()))into.push(x);}nflRep.seasons.push(y);}
  nflSnaps=snaps;nflRosters=ros;}catch{nflRep.status="unavailable";}
 stage("nfl_archive",t0);
 return {header:{generatedAt:at,nbaArchive:rep,nflArchive:nflRep,sources:{settlementDocuments:docs,lookbackDays,officialFinals:finals.length}},
  grades:grades.filter(g=>g?.tier==="standard"),finals,espn,nflSnaps,nflRosters};
}
// phase null = the whole report; "development" or "reserve" = one split of it (see src/challenger-split-parts.cjs).
// share [i,n] = refit only that share of v4's ablation groups; null = all of them.
function evaluateInputs(input,{root=path.join(__dirname,".."),phase=null,share=null,skipDiscarded=true,reuse=true}={}){
 let t0=Date.now();const {generatedAt,nbaArchive,nflArchive}=input.header,nba=buildNbaContext(input.espn),nflRep={...nflArchive};let nfl=null;
 if(input.nflSnaps&&input.nflRosters)try{nfl=require("../src/nfl-context-v4.cjs").buildNflContext(input.nflSnaps,input.nflRosters);nflRep.players=nfl.players;}catch{nflRep.status="unavailable";}
 t0=stage("contexts",t0);
 const reg=JSON.parse(fs.readFileSync(path.join(root,"config/challenger-v4-reserve.json"),"utf8"));
 // Only v4's own ablation table is published. The older models' tables are discarded, so their refits are skipped.
 const out=withAblationGroups({...(skipDiscarded?{v1:[],v2:[],v3:[]}:{}),...(share?{v4:shareGroups("v4",share)}:{})},()=>(reuse?withReuse:f=>f())(()=>evaluateV4(input.grades,input.finals,phaseOptions({generatedAt,nba,nfl,nbaCoverage:{...nbaArchive,games:nba.games,zoneVerifiedGames:nba.zoneGames,nflSnapCounts:nflRep},
  reserve:{opensFrom:reg.opensFrom,frozenRevision:reg.frozenRevision,currentRevision:revision(root)}},phase))));
 stage("evaluate"+(phase?"_"+phase:""),t0);
 out.sources=input.header.sources;validatePublic(out);return out;
}
async function run(a,opts={}){return evaluateInputs(await loadInputs(a,opts),{root:opts.root});}
const brief=out=>{
 const one=s=>s&&{cut:s.cut,rows:s.rows,slates:s.holdoutSlates,models:Object.fromEntries(Object.entries(s.models).map(([k,v])=>[k,{n:v.n,hit:v.hitRate,brier:v.brier,logLoss:v.logLoss,ece:v.ece}])),
  v4VsV3:s.v4VsV3,v4VsFrozen:s.v4VsFrozen,ablation:s.v4.ablation,anchoring:s.v4.anchoring,mismatch:s.v4.trainingLiveMismatch,
  nbaCoverage:Object.fromEntries(["zoneEff","zoneFreq","usageTrend","starterShift","paceRatio","rZone","wStarter"].map(k=>[k,s.v4.featureCoverage?.[k]]))};
 return {nbaContext:out.nbaContext,development:one(out.development),reserve:out.reserve&&{status:out.reserve.status,...one(out.reserve)}};
};
if(require.main===module)(async()=>{
 const target=process.argv[2];if(target!=="data/challenger-v4-evaluation.json")throw Error("invalid_output");
 const out=await run(archiveFrom(process.env));fs.writeFileSync(target,JSON.stringify(out)+"\n");
 console.log(JSON.stringify(brief(out)));
})().catch(e=>{
 // Diagnostics without data: error class, a sanitized message and the first in-repo stack frame (file:line).
 const frame=String(e?.stack??"").split("\n").map(l=>/\/(src|scripts)\/([a-z0-9-]+\.cjs):(\d+)/.exec(l)).find(Boolean);
 console.error(JSON.stringify({status:"challenger_v4_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified",errorClass:e?.name??null,
  message:String(e?.message??"").replace(/[^A-Za-z0-9 _.:()'-]/g,"").slice(0,160),at:frame?frame[1]+"/"+frame[2]+":"+frame[3]:null}));process.exitCode=1;});
module.exports={run,revision,loadInputs,evaluateInputs,brief};
