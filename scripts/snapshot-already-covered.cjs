"use strict";
// Repeat gate for the pregame snapshot workflow. GitHub fires the 07:45 and 10:45 PT crons hours late, after the
// scheduler's own dispatches have already finished, so each day ended with two more full snapshots of the same frozen
// offers (Dec 24: 16,873 rows three times). A repeat adds no offer, and where the context changed it gives the same
// frozen offer a second probability, which the qualification report then has to drop as conflicting.
// A cron run is skipped only when complete snapshots of today, read back before now, already hold every frozen offer
// that is still open. Anything uncertain (missing offer, unscored model or shard, read error) runs as before.
// Prints "run" or "skip" on stdout and counts only on stderr. Read-only; never writes to the archive.
const S=require("./challenger-pregame-snapshot.cjs"),{dayClock}=require("./public-morning-readiness.cjs");
const dt=Date.parse,MODELS=["v1","v2","v3","v4","v5"],LEAD=45*60000;
const keyOf=r=>JSON.stringify([r.platform,r.offerId,r.asOf]);
// Every model scored on every shard; a deadline or failure leaves "unscored" or another status word.
const complete=s=>MODELS.every(m=>s?.modelStatus?.[m]==="scored")&&!s.modelStatus.unscored;
// open: frozen rows still open now (native offers and secondary Odds API thresholds).
function coverage(open,snaps,t0){
 const used=snaps.filter(s=>complete(s)&&dt(s.readbackAt)<=t0),keys=new Set(),secondaryClocks=new Set();
 for(const s of used)for(const x of s.rows??[]){keys.add(keyOf(x));if(x.secondarySource)secondaryClocks.add(x.asOf);}
 const out={open:open.length,completeSnapshots:used.length,covered:0,secondaryWithoutHistory:0,missing:0};
 for(const r of open){
  if(keys.has(keyOf(r)))out.covered++;
  // A snapshot drops a secondary threshold with too little history. It read that ledger frame if it holds any other
  // threshold with the same clock; the drop is repeated by a later run, so it does not call for one.
  else if(r.secondarySource&&secondaryClocks.has(r.asOf))out.secondaryWithoutHistory++;
  else out.missing++;
 }
 return {...out,skip:out.open>0&&out.covered>0&&out.missing===0};
}
async function openRows(a,date,t0,{todaysRows=S.todaysRows,readLedger=require("./grade-odds-threshold-ledger.cjs").readLedger}={}){
 const open=(await todaysRows(a,date)).filter(r=>dt(r.startAt)>t0+LEAD),ledger=[];
 for(const slot of ["06","09"])ledger.push(...(await readLedger(a,date,slot)).rows);
 return [...open,...require("../src/odds-threshold-slice.cjs").offers(ledger).filter(o=>dt(o.asOf)<=t0&&dt(o.startAt)>t0+LEAD)];
}
async function check(a,{now=()=>Date.now(),readSnapshots=S.readSnapshots,...readers}={}){
 const t0=now(),{date}=dayClock(t0),snaps=await readSnapshots(a,date);
 if(!snaps.length)return {date,skip:false,completeSnapshots:0};
 return {date,...coverage(await openRows(a,date,t0,readers),snaps,t0)};
}
module.exports={complete,coverage,openRows,check};
if(require.main===module)Promise.resolve().then(()=>check(require("./morning-board-identity-join.cjs").archiveFrom(process.env)))
 .then(r=>{console.error(JSON.stringify({gate:"snapshot_already_covered",...r}));console.log(r.skip?"skip":"run");})
 .catch(e=>{console.error(JSON.stringify({gate:"snapshot_already_covered",skip:false,errorClass:e?.name??null}));console.log("run");});
