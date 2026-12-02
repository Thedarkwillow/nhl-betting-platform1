"use strict";
// Reconcile only pending records in the immutable Dec 2 recovery assessment.
// Read current authorized final archives. No board requests, fitting, private
// repository checkout, or mutation of any original forecast or assessment.
const fs=require("node:fs");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {history,verifyRead}=require("./morning-paper-research.cjs");
const {grade}=require("../src/morning-paper-calibration.cjs");
const base="morning/paper-cal-v1",assessmentKey=base+"/assessments/2026-12-02-recovery.json";
const targets=[
 {date:"2026-11-29",slot:"09",sport:"NFL",count:157,pending:10},
 {date:"2026-11-29",slot:"09",sport:"NBA",count:23,pending:1},
 {date:"2026-11-30",slot:"06",sport:"NHL",count:35,pending:2}
];
const encode=x=>Buffer.from(JSON.stringify(x)+"\n"),parse=b=>JSON.parse(b.toString()),dt=Date.parse;
const key=r=>JSON.stringify([r.sport,r.slot,r.platform,r.offerId,r.asOf]);
function reason(r,finals){
 const e=finals.filter(v=>v.sport===r.sport&&v.eventId===r.eventId);
 if(!e.length)return "event_missing_from_accepted_final_history";
 const p=e.filter(v=>v.playerId===r.playerId);
 if(!p.length)return "player_missing_from_accepted_final_history";
 if(!p.some(v=>v.market===r.market))return "market_missing_from_accepted_final_history";
 return "conflicting_or_clock_incompatible_final";
}
function reconcile(f,previous,finals,at){
 const map=new Map(previous.map(r=>[key(r),r]));
 if(map.size!==previous.length)throw Error("duplicate_assessment_grade");
 const pending=[],corrections=[],counts={};
 for(const r of f.rows){
  const old=map.get(key(r));
  if(!old||!["higher","lower","tie","void","pending"].includes(old.outcome)||
   !Object.keys(r).every(k=>JSON.stringify(r[k])===JSON.stringify(old[k])))throw Error("assessment_original_mismatch");
  if(old.outcome==="pending")pending.push(r);
 }
 for(const r of grade({...f,rows:pending},finals,at)){
  const k=r.outcome==="pending"?reason(r,finals):"resolved_"+r.outcome;
  counts[k]=(counts[k]??0)+1;
  if(r.outcome!=="pending")corrections.push(r);
 }
 return {pendingBefore:pending.length,newlyResolved:corrections.length,stillPending:pending.length-corrections.length,counts,corrections};
}
async function run(a,{at=new Date().toISOString(),load=history,revision=process.env.GITHUB_SHA}={}){
 if(!Number.isFinite(dt(at))||!/^[a-f0-9]{40}$/.test(revision??""))throw Error("invalid_recovery_clock");
 const b=await a.read(assessmentKey),previous=parse(b);
 if(previous.kind!=="restricted_morning_paper_settlement_v1"||previous.report?.date!=="2026-12-02"||
  previous.report?.assessment!=="recovery"||!Array.isArray(previous.grades))throw Error("invalid_recovery_assessment");
 const finals=load(ROOT,at),results=[],corrections=[];
 for(const s of targets){
  const k=[base,s.date,s.slot,s.sport,"deployment"].join("/"),receipt=parse(await a.read(k+"/receipt.json"));
  if(!/^[a-f0-9]{64}$/.test(receipt.digest??""))throw Error("invalid_freeze_receipt");
  const raw=await a.read(k+"/frames/"+receipt.digest+".json"),f=parse(raw);
  if(sha(raw)!==receipt.digest||!verifyRead(f,receipt)||f.date!==s.date||f.slot!==s.slot||f.rows.length!==s.count||
    f.rows.some(r=>r.sport!==s.sport||r.platform!=="PrizePicks"))throw Error("invalid_original_freeze");
  const g=reconcile(f,previous.grades,finals,at);
  if(g.pendingBefore!==s.pending)throw Error("unexpected_pending_denominator");
  corrections.push(...g.corrections);const {corrections:unused,...counts}=g;results.push({...s,...counts,sourceDigest:receipt.digest});
 }
 // Dec 1 directional report is a distinct ledger, not accessible through this
 // public paper lane. Preserve its exact published absence audit and no-grade.
 const d=JSON.parse(fs.readFileSync(ROOT+"/data/daily-grade-2026-12-01.json","utf8")),audit=d.nhl?.officialBoxscoreAppearanceAudit;
 if(d.slateDate!=="2026-12-01"||d.nhl?.all?.pending!==2||audit?.originallyPending!==2||
  audit?.absentFromOfficialFinalPlayerRows!==2||audit?.confirmedPlatformVoids!==0)throw Error("unexpected_dec01_aggregate");
 const packet={kind:"restricted_targeted_pending_grade_reconciliation_v1",at,revision,assessmentDigest:sha(b),results,corrections};
 const data=encode(packet),digest=sha(data);
 await immutable(a,base+"/targeted-reconciliation/2026-11-29-to-2026-12-01/"+digest+".json",data);
 return {kind:"public_targeted_pending_grade_receipt_v1",at,revision,assessmentDigest:sha(b),derivativeDigest:digest,
  results,pendingBefore:15,newlyResolved:corrections.length,stillPending:15-corrections.length,
  december1:{pending:2,status:"original_directional_ledger_unavailable_public_aggregate_only",absentOfficialRows:2},
  paidRequests:0,providerRequests:0,rawRowsPublished:0,originalForecastsMutated:false,originalAssessmentsMutated:false,
  platformSettlementVerified:false,modelPromoted:false};
}
if(require.main===module)run(archiveFrom(process.env)).then(r=>{console.log(JSON.stringify(r));}).catch(()=>{console.error(JSON.stringify({status:"targeted_reconciliation_unverified"}));process.exitCode=1;});
module.exports={reconcile,reason,run};
