"use strict";
// Snapshot clock gate: if a Pregame context holds run started shortly before this snapshot and is still running,
// wait (bounded) for it to finish so its verified holds readback precedes the snapshot clock. The snapshot only uses
// holds read back before its clock, so without this a 10:41 PT holds run lands after a 10:45 PT clock.
// Read-only GitHub Actions metadata; never dispatches anything. Prints the clock to use (UTC ISO seconds).
const RECENT_MS=20*60000;
// Runs that can still produce a holds readback: created within RECENT_MS of now and not completed.
function pendingHolds(runs,now){
 return (runs??[]).filter(r=>r&&r.status!=="completed"&&Number.isFinite(Date.parse(r.created_at))&&now-Date.parse(r.created_at)<=RECENT_MS&&Date.parse(r.created_at)<=now);
}
async function waitForHolds({repo=process.env.GITHUB_REPOSITORY,token=process.env.GITHUB_TOKEN,maxMs=Number(process.env.SNAPSHOT_HOLDS_WAIT_MIN||15)*60000,every=30000,
 client=fetch,clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const start=clock();let polls=0,waited=false;
 while(true){
  let runs=null;
  try{const r=await client("https://api.github.com/repos/"+repo+"/actions/workflows/context-holds.yml/runs?per_page=10",{headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","User-Agent":"snapshot-holds-gate/1.0"},signal:AbortSignal.timeout(20000)});
   if(r.ok)runs=(await r.json()).workflow_runs;}catch{}
  polls++;
  if(!runs)return {status:"holds_status_unknown",polls,waitedSeconds:Math.round((clock()-start)/1000)};
  const p=pendingHolds(runs,clock());
  if(!p.length)return {status:waited?"holds_completed_before_clock":"no_recent_holds_run",polls,waitedSeconds:Math.round((clock()-start)/1000)};
  if(clock()-start>=maxMs)return {status:"holds_wait_timeout",polls,pending:p.length,waitedSeconds:Math.round((clock()-start)/1000)};
  waited=true;await sleep(every);
 }
}
module.exports={pendingHolds,waitForHolds,RECENT_MS};
if(require.main===module)waitForHolds().then(r=>{console.error(JSON.stringify(r));console.log(new Date().toISOString().slice(0,19)+"Z");});
