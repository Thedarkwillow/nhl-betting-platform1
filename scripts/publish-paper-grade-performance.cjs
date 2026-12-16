"use strict";
// Reads immutable restricted settlements, writes only a counts-only deduplicated summary. No network, no paid calls.
const fs=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {summarize}=require("../src/paper-grade-performance.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const base="morning/paper-cal-v1/assessments/";
const {readSettlement}=require("../src/settlement-archive.cjs");
const gradeKey=r=>JSON.stringify([r.sport,r.slot,r.platform,r.offerId,r.asOf]);
// Loads deduplicated-by-appearance grade rows (settlements plus evidenced participation settlements).
async function load(a,{now=()=>new Date(),lookbackDays=7}={}){
 const t=Date.parse(now().toISOString()),saved=new Map();let docs=0;
 for(let i=0;i<=lookbackDays;i++){
  const d=dayClock(t-i*86400000).date;
  const intraday=i<=1?Array.from({length:48},(_,h)=>base+d+"-intraday-"+String(Math.floor(h/2)).padStart(2,"0")+(h%2?"30":"00")+".json"):[];
  for(const key of [base+d+".json",base+d+"-recovery.json",...intraday]){
   const got=await readSettlement(a,key);
   if(!got)continue;
   const doc=got.doc;
   if(doc?.kind!=="restricted_morning_paper_settlement_v1"||!Array.isArray(doc.grades))throw Error("invalid_settlement_archive");
   docs++;
   for(const r of doc.grades){const k=gradeKey(r),old=saved.get(k);if(!old||old.outcome==="pending"&&r.outcome!=="pending")saved.set(k,r);}
  }
 }
 if(!docs)throw Error("no_settlement_archive");
 // Participation settlements (separate immutable chain): replace a pending row only with an evidenced void.
 const part=await require("./resolve-pending-participation.cjs").readParticipation(a,t,lookbackDays);let participationVoids=0;
 let participationZeroSettlements=0;
 for(const r of part){const k=gradeKey(r),old=saved.get(k);if(old?.outcome!=="pending"||!r.settlement?.rule)continue;
  if(r.outcome==="void"){saved.set(k,r);participationVoids++;}
  else if(["higher","lower","push"].includes(r.outcome)&&r.actual===0&&r.settlement.reason==="participated_no_stat_recorded"&&require("./resolve-pending-participation.cjs").ZERO_VERIFIED.has(r.settlement.verification)){saved.set(k,r);participationZeroSettlements++;}}
 return {rows:[...saved.values()],t,sources:{settlementDocuments:docs,lookbackDays,participationVoids,participationZeroSettlements}};
}
async function run(a,opts={}){const {rows,t,sources}=await load(a,opts);return summarize(rows,{generatedAt:new Date(t).toISOString(),sources});}
if(require.main===module)(async()=>{
 const out=process.argv[2];
 if(!/^data\/paper-grade-performance\.json$/.test(out||""))throw Error("invalid_output");
 const s=await run(archiveFrom(process.env));
 fs.writeFileSync(out,JSON.stringify(s)+"\n");
 console.log(JSON.stringify({kind:s.kind,dedup:s.deduplication,overall:s.overall,byTier:Object.fromEntries(Object.entries(s.byTier).map(([k,v])=>[k,{rows:v.rows,correct:v.correct,incorrect:v.incorrect,pending:v.pending}])),
  byCohort:Object.fromEntries(Object.entries(s.byCohort??{}).map(([k,v])=>[k,{rows:v.overall.rows,correct:v.overall.correct,incorrect:v.overall.incorrect,push:v.overall.push,void:v.overall.void,pending:v.overall.pending,hitRate:v.overall.hitRate,brier:v.overall.brier,logLoss:v.overall.logLoss}]))}));
})().catch(()=>{console.error("Paper grade performance stopped safely.");process.exitCode=1;});
module.exports={run,load};
