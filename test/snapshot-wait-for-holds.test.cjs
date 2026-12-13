"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {pendingHolds,waitForHolds}=require("../scripts/snapshot-wait-for-holds.cjs");
const now=Date.parse("2026-12-13T18:45:38Z"),iso=ms=>new Date(ms).toISOString();
test("only recent, unfinished holds runs hold the clock",()=>{
 const runs=[{status:"in_progress",created_at:iso(now-4*60000)},{status:"queued",created_at:iso(now-60000)},{status:"completed",created_at:iso(now-3*60000)},
  {status:"in_progress",created_at:iso(now-30*60000)},{status:"in_progress",created_at:"bad"},null];
 a.equal(pendingHolds(runs,now).length,2);a.deepEqual(pendingHolds(undefined,now),[]);
});
const fake=seq=>{let i=0;return async()=>({ok:true,json:async()=>({workflow_runs:seq[Math.min(i++,seq.length-1)]})});};
test("waits for the 10:41 holds run, then releases the clock",async()=>{
 let t=now;const running=[{status:"in_progress",created_at:iso(now-4*60000)}],done=[{status:"completed",created_at:iso(now-4*60000)}];
 const r=await waitForHolds({repo:"o/r",token:"x",client:fake([running,running,done]),clock:()=>t,sleep:async ms=>{t+=ms;}});
 a.equal(r.status,"holds_completed_before_clock");a.equal(r.polls,3);a.equal(r.waitedSeconds,60);
});
test("no recent holds run: no wait; API failure: no wait; bounded at the limit",async()=>{
 let t=now;a.equal((await waitForHolds({repo:"o/r",token:"x",client:fake([[]]),clock:()=>t,sleep:async ms=>{t+=ms;}})).status,"no_recent_holds_run");
 a.equal((await waitForHolds({repo:"o/r",token:"x",client:async()=>{throw Error("x");},clock:()=>t})).status,"holds_status_unknown");
 t=now;let start=now;const stuck=[{status:"in_progress",created_at:iso(now-60000)}];
 const r=await waitForHolds({repo:"o/r",token:"x",maxMs:15*60000,client:async()=>({ok:true,json:async()=>({workflow_runs:[{status:"in_progress",created_at:iso(t-60000)}]})}),clock:()=>t,sleep:async ms=>{t+=ms;}});
 a.equal(r.status,"holds_wait_timeout");a.ok(t-start<=15*60000+30000);
});
