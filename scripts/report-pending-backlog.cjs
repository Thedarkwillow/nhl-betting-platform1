"use strict";
const fs=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {load}=require("./publish-paper-grade-performance.cjs");
const {history,verifyRead}=require("./morning-paper-research.cjs");
const {prepare,append,recoveryGuard}=require("../src/overdue-exact-grade-recovery.cjs");
const key=r=>JSON.stringify([r.sport,r.slot,r.platform,r.offerId,r.asOf]);
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {classify,auditExactFinals}=require("../src/pending-backlog.cjs");
async function run(a,{now=()=>new Date(),recover=false,allowed=async()=>false,clock=Date.now}={}){
 const {rows,conflictedRows,t,sources}=await load(a,{now,lookbackDays:21});
 const at=new Date(t).toISOString();let pending=rows.filter(r=>r.outcome==="pending");
 const finals=history(ROOT,at);
 let exactRecovery={status:"audit_only",rows:0};
 if(recover){
  if(!await allowed())exactRecovery={status:"recovery_protected_or_overlap",rows:0};
  else{
   const p=await prepare(a,{rows,conflictedRows,finals,now:at,verifyRead});
   const r=await append(a,p,{now:at,clock,allowed});
   // Only rows whose append AND immutable index readback succeeded leave the backlog.
   // A concurrent or failed publication never suppresses the pending original.
   exactRecovery={status:r.status,rows:r.rows,preparation:p.count,...(r.readbackAt?{readbackAt:r.readbackAt}:{})};
   if(r.status==="exact_overdue_grade_recovery_readback_verified"){
    const done=new Set(r.recovered.map(key));pending=pending.filter(x=>!done.has(key(x)));
   }
  }
 }
 return {kind:"public_pending_backlog_v1",generatedAt:exactRecovery.readbackAt??at,evidenceAsOf:at,researchOnly:true,modelApproved:false,sources,
  rule:"Pending forecasts by reason. future_event: not started or started under 6 hours ago. missing_final: no official final archived for the event. identity_failure: player never seen in official finals or event outside the official namespace. unresolved_settlement: final and player known but this market has no value (participation, void or zero-stat question) or start clock disagrees. Audit-only by default; opt-in exact recovery removes only independently graded, immutable-readback-confirmed originals.",
  exactRecovery,...classify(pending,finals,at),exactFinalAudit:auditExactFinals(pending,finals,at)};
}
function validatePublic(x){if(x?.kind!=="public_pending_backlog_v1"||x.modelApproved!==false||/"(playerId|eventId|offerId|player|team)"/.test(JSON.stringify(x)))throw Error("pending_backlog_contract");return true;}
module.exports={run,validatePublic};
if(require.main===module)(async()=>{const out=process.argv[2];if(out!=="data/pending-backlog.json")throw Error("invalid_output");
 const recover=process.argv[3]==="--recover-exact";
 const r=await run(archiveFrom(process.env),{recover,allowed:recoveryGuard()});validatePublic(r);fs.writeFileSync(out,JSON.stringify(r)+"\n");
 console.log(JSON.stringify({total:r.total,byReason:r.byReason,bySport:r.bySport,settlementDetail:r.settlementDetail,missingFinalEvents:r.missingFinalEvents,exactFinalAudit:r.exactFinalAudit.counts,exactRecovery:r.exactRecovery}));
})().catch(e=>{console.error(JSON.stringify({status:"pending_backlog_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
