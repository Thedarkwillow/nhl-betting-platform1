"use strict";
// Reads immutable restricted settlements, writes only a counts-only deduplicated summary. No network, no paid calls.
const fs=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {summarize}=require("../src/paper-grade-performance.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const base="morning/paper-cal-v1/assessments/";
const {readSettlement}=require("../src/settlement-archive.cjs");
const gradeKey=r=>JSON.stringify([r.sport,r.slot,r.platform,r.offerId,r.asOf]);
const Q=require("../src/model-qualification.cjs");
const {readExactRecoveries}=require("../src/overdue-exact-grade-recovery.cjs");
const intradayKeys=d=>Array.from({length:48},(_,h)=>base+d+"-intraday-"+String(Math.floor(h/2)).padStart(2,"0")+(h%2?"30":"00")+".json");
const nextDate=d=>new Date(Date.parse(d+"T12:00:00Z")+86400000).toISOString().slice(0,10);
const MAX_OLDER_DOCUMENTS_PER_DATE=8, RECOVERY_BUDGET_MS=12*60*1000;
// No listing or extra provider calls. Inspect bounded newest existing half-hour archives only for older
// Pacific dates that contain a still-unresolved exact snapshot. Retain the newest-document pass,
// then use a bounded deeper pass on the largest unresolved cohorts. Re-evaluate the same dates every run:
// a result cannot disappear merely because the date has aged out of the regular two-day scan.
// The scan is bounded by time and document count; only fully probed targeted dates certify discovery.
async function recoverHistorical(a,{t,lookbackDays,targets,saved,conflicts,retain}){
 const diagnostics={completeDiscovery:false,maxDocumentsPerDate:MAX_OLDER_DOCUMENTS_PER_DATE,targetedDays:0,keysProbed:0,documents:0,recoveredTargets:0,unresolvedTargets:0,fullyProbedDays:0,budgetLimited:false,bytesRead:0};
 const unique=new Map(targets.filter(x=>!x.secondarySource&&Number.isFinite(Date.parse(x.asOf))).map(x=>[Q.gradeJoinKey(x),x]));
 const oldDates=new Set(Array.from({length:Math.max(0,lookbackDays-1)},(_,i)=>dayClock(t-(i+2)*86400000).date));
 const {scanHistoricalIntraday,targetGradeIndex,historicalScope,futureJoinChanges}=require("../src/historical-intraday-discovery.cjs");
 const index=()=>targetGradeIndex(saved,conflicts,unique);
 const resolved=(x,g)=>{const v=g.get(Q.gradeJoinKey(x));return !!v?.row&&!v.conflict&&!Q.gradeIdentityReason(x,v.row)&&Q.terminal(v.row)&&
  [null,"push","void"].includes(Q.gradeOutcomeReason(x,v.row));};
 const initial=index(),byDate=new Map(),needs=new Map();
 for(const [k,x] of unique){
  if(resolved(x,initial)||initial.get(k)?.conflict)continue;
  const d=dayClock(Date.parse(x.asOf)).date,st=Number.isFinite(Date.parse(x.startAt))?dayClock(Date.parse(x.startAt)).date:d;
  const dates=[...new Set([d,nextDate(d),st,nextDate(st)])].filter(v=>oldDates.has(v));
  if(!dates.length)continue;
  needs.set(k,x);
  for(const date of dates)(byDate.get(date)??byDate.set(date,new Set()).get(date)).add(k);
 }
 diagnostics.targetedDays=byDate.size;
 const scope=historicalScope(needs,byDate,t);
 diagnostics.targetScope={...scope.counts,initialIndexedJoinKeys:initial.size,initialGradeAppearances:saved.size+conflicts.size};
 Object.assign(diagnostics,await scanHistoricalIntraday({
  dates:[...byDate].sort(([a],[b])=>b.localeCompare(a)),
  keysForDate:date=>intradayKeys(date).reverse(),
  read:key=>readSettlement(a,key),
  retain:(got,keys)=>{for(const r of got.doc.grades)if(keys.has(Q.gradeJoinKey(r)))retain(r);},
  priority:()=>{const after=index();return keys=>{let n=0;for(const k of keys)if(!resolved(needs.get(k),after)&&!after.get(k)?.conflict)n++;return n;};},
  perDate:MAX_OLDER_DOCUMENTS_PER_DATE,additional:8,budgetMs:RECOVERY_BUDGET_MS,futureOnlyDates:scope.futureOnlyDates,
 }));
 const after=index();
 Object.assign(diagnostics.targetScope,futureJoinChanges(scope.futureKeys,initial,after),{finalIndexedJoinKeys:after.size});
 for(const x of needs.values())if(resolved(x,after))diagnostics.recoveredTargets++;else diagnostics.unresolvedTargets++;
 return diagnostics;
}
// Backlog recovery needs full pending originals, but only exact identity and
// terminal disposition for already decided rows. Keep every field consulted
// by conflictingGrades; prepare() holds any terminal or conflicting join.
// No projection is used by the ordinary paper loader. Qualification uses a
// distinct opt-in projection which also keeps final and participation clocks.
function terminalIndexRow(r){
 const out={};
 for(const k of ["sport","slot","platform","offerId","asOf","market","eventId","playerId","period","line","startAt","tier","outcome","actual"])out[k]=r[k];
 out.sides=r.sides;out.sideTiers={Higher:r.sideTiers?.Higher,Lower:r.sideTiers?.Lower};
 out.baseline={higher:r.baseline?.higher,lower:r.baseline?.lower,tie:r.baseline?.tie};
 return out;
}
// Qualification joins only exact identity, offered sides and their stated payout, historical mass,
// outcome and final/verified-zero evidence from grades. Current context,
// weights, advanced factors and score revisions come from immutable snapshots.
// Keep pending as well as terminal rows; a missing row changes rejection counts.
// Most Underdog rows repeat a few multiplier pairs, so equal ones are one object.
const payouts=new Map();
function sharedPayout(p){
 if(!p)return null;
 const k=(p.higher??"")+"|"+(p.lower??"");return payouts.get(k)??payouts.set(k,p).get(k);
}
function qualificationIndexRow(r){
 const out=terminalIndexRow(r);out.officialFinalAt=r.officialFinalAt;
 if(r.settlement!=null)out.settlement={reason:r.settlement.reason,rule:r.settlement.rule,verification:r.settlement.verification,resolvedAt:r.settlement.resolvedAt};
 if(r.platform==="Underdog")out.pays=sharedPayout(Q.statedPayout(r));
 return out;
}
// Loads deduplicated-by-appearance grade rows (settlements plus evidenced participation settlements).
async function load(a,{now=()=>new Date(),lookbackDays=7,historicalTargets=[],backlogOnly=false,qualificationOnly=false,phase=()=>{}}={}){
 if(backlogOnly&&qualificationOnly)throw Error("incompatible_grade_projection");
 if(backlogOnly&&historicalTargets.length)throw Error("backlog_only_historical_targets");
 const t=Date.parse(now().toISOString()),saved=new Map(),conflicts=new Map();let docs=0,exactOverdueDocuments=0;
 const retain=r=>{const k=gradeKey(r),old=saved.get(k);
  if(conflicts.has(k))return;
  if(old&&Q.conflictingGrades(old,r)){conflicts.set(k,{...old,outcome:"conflict"});saved.delete(k);return;}
  if(!old||old.outcome==="pending"&&r.outcome!=="pending"){saved.set(k,qualificationOnly?qualificationIndexRow(r):backlogOnly&&Q.terminal(r)?terminalIndexRow(r):r);return true;}
  return false;
 };
 for(let i=0;i<=lookbackDays;i++){
  const d=dayClock(t-i*86400000).date;
  const intraday=i<=1?intradayKeys(d):[];
  for(const key of [base+d+".json",base+d+"-recovery.json",...intraday]){
   const got=await readSettlement(a,key);
   if(!got)continue;
   docs++;
   for(const r of got.doc.grades)retain(r);
  }
  // Exact, append-only recovery is indexed by actual settlement date, not the original freeze date.
  for(const got of await readExactRecoveries(a,d,t)){
   docs++;exactOverdueDocuments++;
   for(const r of got.doc.grades)retain(r);
  }
  if(backlogOnly||qualificationOnly)phase("settlement_day_reduced",{dayIndex:i,rows:saved.size,conflicts:conflicts.size});
 }
 if(qualificationOnly)phase("historical_discovery_start",{rows:saved.size,conflicts:conflicts.size,targets:historicalTargets.length});
 const historicalIntraday=historicalTargets.length?await recoverHistorical(a,{t,lookbackDays,targets:historicalTargets,saved,conflicts,retain}):null;
 docs+=historicalIntraday?.documents??0;
 if(qualificationOnly)phase("historical_discovery_complete",{rows:saved.size,conflicts:conflicts.size});
 if(!docs)throw Error("no_settlement_archive");
 // Participation settlements (separate immutable chain). Do not replace an existing terminal grade.
 // A conflicting independently evidenced terminal result is held for review, never silently overwritten.
 if(qualificationOnly)phase("participation_start",{rows:saved.size,conflicts:conflicts.size});
 const part=await require("./resolve-pending-participation.cjs").readParticipation(a,t,lookbackDays);let participationVoids=0,participationZeroSettlements=0;
 for(const r of part){const k=gradeKey(r),old=saved.get(k);if(!old||!r.settlement?.rule)continue;
  if(r.outcome==="void"){const inserted=retain(r);if(old.outcome==="pending"&&inserted)participationVoids++;}
  else if(["higher","lower","push"].includes(r.outcome)&&r.actual===0&&r.settlement.reason==="participated_no_stat_recorded"&&require("./resolve-pending-participation.cjs").ZERO_VERIFIED.has(r.settlement.verification)){const inserted=retain(r);if(old.outcome==="pending"&&inserted)participationZeroSettlements++;}}
 if(backlogOnly||qualificationOnly)phase("participation_complete",{rows:saved.size,conflicts:conflicts.size});
 return {rows:[...saved.values()],conflictedRows:[...conflicts.values()],t,sources:{settlementDocuments:docs,lookbackDays,participationVoids,participationZeroSettlements,conflictingGradeAppearances:conflicts.size,exactOverdueDocuments,...(historicalIntraday?{historicalIntraday}:{})}};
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



