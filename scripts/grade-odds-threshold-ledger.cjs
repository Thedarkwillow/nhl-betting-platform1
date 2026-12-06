"use strict";
// Grades the separate restricted NBA Odds API threshold ledger. Secondary-source thresholds only:
// never native PrizePicks/Underdog offers, tiers or settlements. Reads archives, makes no network or paid calls.
const fs=require("node:fs");
const {archiveFrom,sha}=require("./morning-board-identity-join.cjs");
const {grade}=require("../src/morning-paper-calibration.cjs");
const {summarize}=require("../src/paper-grade-performance.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const dt=Date.parse,DAY=86400000;
const parse=b=>b?JSON.parse(Buffer.isBuffer(b)?b.toString():b):null;
const rowId=r=>JSON.stringify([r.book,r.nativeEventId,r.nativePlayerId,r.market,r.period,r.statLine]);
async function readLedger(a,date,slot){
 const base=["morning",date,slot,"odds-dfs-scheduled"].join("/"),report=parse(await a.read(base+"/run-receipt.json",{missingOk:true}));
 const rows=[];let events=0,invalid=0;
 for(const e of report?.events??[]){
  if(e.sport!=="NBA"||!/^[a-f0-9]{64}$/.test(e.sha256??""))continue;
  const root=["morning","odds-threshold-paper-v1",date,slot,"NBA",e.eventId,e.sha256].join("/");
  const rc=parse(await a.read(root+"/receipt.json",{missingOk:true}));
  if(!rc)continue;
  const raw=await a.read(root+"/frames/"+rc.digest+".json",{missingOk:true});
  if(!raw||sha(raw)!==rc.digest){invalid++;continue;}
  const f=parse(raw);
  if(f.kind!=="restricted_odds_threshold_paper_v1"||f.source!=="The Odds API"||f.operatorOfferVerified!==false||f.rows?.length!==rc.rows){invalid++;continue;}
  events++;rows.push(...f.rows.map(r=>({...r,slot,date})));
 }
 return {rows,events,invalid};
}
// Pure: ledger rows + official finals -> deduplicated graded secondary-source rows.
function gradeRows(rows,finals,now){
 const kept=new Map();
 for(const r of rows){const k=rowId(r),o=kept.get(k);if(!o||dt(r.asOf)<dt(o.asOf))kept.set(k,r);}
 const frame={rows:[...kept.values()].map(r=>({sport:"NBA",market:r.market,eventId:r.nativeEventId,playerId:r.nativePlayerId,line:r.statLine,startAt:r.startAt,asOf:r.asOf,
  platform:"Odds API threshold · "+(r.book==="prizepicks"?"PrizePicks-labelled":"Underdog-labelled"),period:r.period,tier:"unclassified",model:r.model,sides:["Higher","Lower"],
  probability:r.shadowProbability,baseline:{higher:0.5,lower:0.5,tie:0}}))};
 return {graded:grade(frame,finals,now),inputRows:rows.length,unique:kept.size};
}
function secondarySummary(graded,meta,generatedAt){
 const s=summarize(graded,{generatedAt,sources:meta});
 return {...s,kind:"public_nba_secondary_threshold_performance_v1",secondarySource:true,source:"The Odds API",nativeOffersVerified:false,platformSettlementVerified:false,
  note:"Secondary-source thresholds labelled by book; not native PrizePicks or Underdog offers, tiers or settlements."};
}
async function run(a,{now=()=>new Date(),lookbackDays=14,loadFinals}={}){
 const t=now().toISOString(),all=[];let events=0,invalid=0,slots=0;
 for(let i=0;i<=lookbackDays;i++){
  const date=dayClock(dt(t)-i*DAY).date;
  for(const slot of ["06","09"]){const x=await readLedger(a,date,slot);slots++;all.push(...x.rows);events+=x.events;invalid+=x.invalid;}
 }
 const finals=await loadFinals(t),g=gradeRows(all,finals,t);
 return secondarySummary(g.graded,{ledgerEvents:events,invalidFrames:invalid,slotsRead:slots,lookbackDays,inputRows:g.inputRows,uniqueThresholds:g.unique},t);
}
if(require.main===module)(async()=>{
 const out=process.argv[2];if(out!=="data/nba-secondary-threshold-performance.json")throw Error("invalid_output");
 const {history}=require("./morning-paper-research.cjs");
 const s=await run(archiveFrom(process.env),{loadFinals:t=>history(require("./build-current-prop-nfl-rush-context.cjs").ROOT,t,{sport:"NBA"})});
 fs.writeFileSync(out,JSON.stringify(s)+"\n");
 console.log(JSON.stringify({kind:s.kind,sources:s.sources,overall:s.overall}));
})().catch(()=>{console.error("NBA secondary threshold grading stopped safely.");process.exitCode=1;});
module.exports={run,gradeRows,secondarySummary,readLedger};
