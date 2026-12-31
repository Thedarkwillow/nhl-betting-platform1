"use strict";
const fs=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {load}=require("./publish-paper-grade-performance.cjs");
const {history,verifyRead}=require("./morning-paper-research.cjs");
const {prepare,append,recoveryGuard}=require("../src/overdue-exact-grade-recovery.cjs");
const key=r=>JSON.stringify([r.sport,r.slot,r.platform,r.offerId,r.asOf]);
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {classify,auditExactFinals}=require("../src/pending-backlog.cjs");
// Keep exact eligible finals (including conflicts and duplicate clocks), one
// witness for each pending player and event/player, and the last eligible
// final for each pending event. This preserves classify()'s event clock and
// historical player presence checks without retaining unrelated market rows.
function loadPendingFinals(pending,at,{readHistory=history,root=ROOT,phase=()=>{}}={}){
 const cutoff=Date.parse(at)-6*3600000,finals=[];
 const event=r=>r.sport+"|"+r.eventId,player=r=>r.sport+"|"+r.playerId,pair=r=>event(r)+"|"+r.playerId;
 const stat=r=>JSON.stringify([r.sport,r.market,r.eventId,r.playerId]);
 for(const sport of ["NBA","NHL","NFL"]){
  const overdue=pending.filter(r=>r.sport===sport&&Date.parse(r.startAt)<cutoff);
  if(!overdue.length)continue;
  const events=new Set(overdue.map(event)),players=new Set(overdue.map(player)),pairs=new Set(overdue.map(pair)),stats=new Set(overdue.map(stat));
  const source=readHistory(root,at,{sport,retainFiles:false});
  const kept=new Set(),last=new Map(),seenPlayer=new Set(),seenPair=new Set();
  for(let i=0;i<source.length;i++){
   const v=source[i];if(v.officialFinal!==true||!(Date.parse(v.availableAt)<=Date.parse(at)))continue;
   const e=event(v),p=player(v),j=pair(v);
   if(stats.has(stat(v)))kept.add(i);
   if(events.has(e))last.set(e,i);
   if(players.has(p)&&!seenPlayer.has(p)){seenPlayer.add(p);kept.add(i);}
   if(pairs.has(j)&&!seenPair.has(j)){seenPair.add(j);kept.add(i);}
  }
  for(const i of last.values())kept.add(i);
  for(const i of [...kept].sort((a,b)=>a-b))finals.push(source[i]);
  phase("history_sport_projected",{sport,officialRows:source.length,retained:kept.size});
 }
 return finals;
}
function reportPhase(phase,counts){console.log(JSON.stringify({status:"pending_backlog_phase",phase,...counts,heapUsedMiB:Math.round(process.memoryUsage().heapUsed/1048576)}));}
async function run(a,{now=()=>new Date(),recover=false,allowed=async()=>false,clock=Date.now,phase=()=>{}}={}){
 phase("load_grades",{});
 const {rows,conflictedRows,t,sources}=await load(a,{now,lookbackDays:21,backlogOnly:true,phase});
 const at=new Date(t).toISOString();let pending=rows.filter(r=>r.outcome==="pending");
 phase("grade_load_complete",{rows:rows.length,pending:pending.length,conflicts:conflictedRows.length});
 const finals=loadPendingFinals(pending,at,{phase});
 phase("history_complete",{finals:finals.length});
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
  rule:"Pending forecasts by reason. future_event: not started or started under 6 hours ago (notOverdueClockDetail splits it by scheduled start; a reached start is not proof of play). missing_final: no official final archived for the event. identity_failure: player never seen in official finals or event outside the official namespace. unresolved_settlement: final and player known but this market has no value (participation, void or zero-stat question) or start clock disagrees. Audit-only by default; opt-in exact recovery removes only independently graded, immutable-readback-confirmed originals.",
  exactRecovery,...classify(pending,finals,at),exactFinalAudit:auditExactFinals(pending,finals,at)};
}
function validatePublic(x){if(x?.kind!=="public_pending_backlog_v1"||x.modelApproved!==false||/"(playerId|eventId|offerId|player|team)"/.test(JSON.stringify(x)))throw Error("pending_backlog_contract");return true;}
module.exports={run,validatePublic,loadPendingFinals};
if(require.main===module)(async()=>{const out=process.argv[2];if(out!=="data/pending-backlog.json")throw Error("invalid_output");
 const recover=process.argv[3]==="--recover-exact";
 const r=await run(archiveFrom(process.env),{recover,allowed:recoveryGuard(),phase:reportPhase});validatePublic(r);fs.writeFileSync(out,JSON.stringify(r)+"\n");
 console.log(JSON.stringify({total:r.total,byReason:r.byReason,notOverdueClockDetail:r.notOverdueClockDetail.totals,bySport:r.bySport,settlementDetail:r.settlementDetail,missingFinalEvents:r.missingFinalEvents,exactFinalAudit:r.exactFinalAudit.counts,exactRecovery:r.exactRecovery}));
})().catch(e=>{console.error(JSON.stringify({status:"pending_backlog_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});

