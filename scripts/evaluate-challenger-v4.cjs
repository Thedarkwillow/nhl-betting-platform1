"use strict";
// Runs challenger v4 against frozen v1, v2 and v3 on the same graded forecasts and archived finals. NBA context comes
// from the restricted reconciled ESPN game archive (read only; no network requests).
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {readGrades,finalsAsOfEachFreeze,attachSpecialTeams}=require("./evaluate-model-challengers.cjs");
const {history}=require("./morning-paper-research.cjs");
const {evaluateV4,validatePublic,V4_FILES}=require("../src/challenger-v4-evaluation.cjs");
const {buildNbaContext}=require("../src/nba-context-v4.cjs");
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
const stage=(name,t0,extra={})=>{if(require.main===module)console.error(JSON.stringify({stage:name,seconds:Math.round((Date.now()-t0)/1000),...extra}));return Date.now();};
async function run(a,{now=()=>new Date(),lookbackDays=45,root=path.join(__dirname,"..")}={}){
 const t=Date.parse(now().toISOString()),at=new Date(t).toISOString();let t0=Date.now();
 const {grades,docs}=await readGrades(a,t,lookbackDays);if(!docs)throw Error("no_settlement_archive");t0=stage("read_grades",t0,{grades:grades.length,docs});
 const finals=finalsAsOfEachFreeze(root,grades,at,history);t0=stage("finals",t0,{finals:finals.length});await attachSpecialTeams(a,finals,at);t0=stage("special_teams",t0);
 const ids=[...new Set(finals.filter(v=>v.sport==="NBA").map(v=>String(v.eventId)))];
 const {docs:espn,rep}=await espnDocs(a,ids),nba=buildNbaContext(espn);t0=stage("nba_context",t0,{games:ids.length});
 // NFL snap counts and rosters (nflverse public release files on GitHub) for the seasons in the finals.
 let nfl=null,nflRep={seasons:[],requests:0};
 try{const {csv}=require("./resolve-pending-participation.cjs"),seasons=[...new Set(finals.filter(v=>v.sport==="NFL").map(v=>/^(\d{4})_/.exec(String(v.eventId))?.[1]).filter(Boolean))].sort().slice(-4);
  const snaps=[],ros=[];for(const y of seasons){for(const [f,into] of [["snap_counts/snap_counts_"+y+".csv",snaps],["weekly_rosters/roster_weekly_"+y+".csv",ros]]){nflRep.requests++;
   const r=await fetch("https://github.com/nflverse/nflverse-data/releases/download/"+f,{signal:AbortSignal.timeout(60000)});if(r.status===200)into.push(...csv(Buffer.from(await r.arrayBuffer()).toString()));}nflRep.seasons.push(y);}
  nfl=require("../src/nfl-context-v4.cjs").buildNflContext(snaps,ros);nflRep.players=nfl.players;}catch{nflRep.status="unavailable";}
 t0=stage("nfl_context",t0);
 const reg=JSON.parse(fs.readFileSync(path.join(root,"config/challenger-v4-reserve.json"),"utf8"));
 const out=evaluateV4(grades,finals,{generatedAt:at,nba,nfl,nbaCoverage:{...rep,games:nba.games,zoneVerifiedGames:nba.zoneGames,nflSnapCounts:nflRep},
  reserve:{opensFrom:reg.opensFrom,frozenRevision:reg.frozenRevision,currentRevision:revision(root)}});
 t0=stage("evaluate",t0);
 out.sources={settlementDocuments:docs,lookbackDays,officialFinals:finals.length};
 validatePublic(out);return out;
}
if(require.main===module)(async()=>{
 const target=process.argv[2];if(target!=="data/challenger-v4-evaluation.json")throw Error("invalid_output");
 const out=await run(archiveFrom(process.env));fs.writeFileSync(target,JSON.stringify(out)+"\n");
 const brief=s=>s&&{cut:s.cut,rows:s.rows,slates:s.holdoutSlates,models:Object.fromEntries(Object.entries(s.models).map(([k,v])=>[k,{n:v.n,hit:v.hitRate,brier:v.brier,logLoss:v.logLoss,ece:v.ece}])),
  v4VsV3:s.v4VsV3,v4VsFrozen:s.v4VsFrozen,ablation:s.v4.ablation,anchoring:s.v4.anchoring,mismatch:s.v4.trainingLiveMismatch,
  nbaCoverage:Object.fromEntries(["zoneEff","zoneFreq","usageTrend","starterShift","paceRatio","rZone","wStarter"].map(k=>[k,s.v4.featureCoverage?.[k]]))};
 console.log(JSON.stringify({nbaContext:out.nbaContext,development:brief(out.development),reserve:out.reserve&&{status:out.reserve.status,...brief(out.reserve)}}));
})().catch(e=>{
 // Diagnostics without data: error class, a sanitized message and the first in-repo stack frame (file:line).
 const frame=String(e?.stack??"").split("\n").map(l=>/\/(src|scripts)\/([a-z0-9-]+\.cjs):(\d+)/.exec(l)).find(Boolean);
 console.error(JSON.stringify({status:"challenger_v4_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified",errorClass:e?.name??null,
  message:String(e?.message??"").replace(/[^A-Za-z0-9 _.:()'-]/g,"").slice(0,160),at:frame?frame[1]+"/"+frame[2]+":"+frame[3]:null}));process.exitCode=1;});
module.exports={run,revision};
