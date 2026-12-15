"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {workKey,pollWorker}=require("../scripts/challenger-pregame-snapshot.cjs");
const t0=Date.parse("2026-12-11T15:45:00Z");
test("work key is a restricted, clock-specific path per model pair",()=>{
 a.equal(workKey(["v2","v4"],t0),"morning/challenger-pregame-v1/work/2026-12-11/2026-12-11T15-45-00-000Z/v2-v4.json");
});
test("poll returns the worker result once present and null after the deadline",async()=>{
 let n=0,now=t0;const store={read:async k=>(++n>=3?Buffer.from(JSON.stringify({keys:["k"],values:{v3:[0.5]}})):null)};
 const r=await pollWorker(store,["v1","v3"],t0,{every:60000,sleep:async ms=>{now+=ms;},clock:()=>now});
 a.deepEqual(r.values.v3,[0.5]);a.equal(n,3);
 now=t0;const empty={read:async()=>null};
 a.equal(await pollWorker(empty,["v1","v3"],t0,{deadline:t0+180000,every:60000,sleep:async ms=>{now+=ms;},clock:()=>now}),null);
 const bad={read:async()=>Buffer.from("{not json")};a.equal(await pollWorker(bad,["v1","v3"],t0,{clock:()=>now}),null);
});
test("each worker is accepted on its own bit-identical check",()=>{
 const {acceptWorkers}=require("../scripts/challenger-pregame-snapshot.cjs");
 const keys=["a","b"],mine={v1:[0.1,null],v2:[0.2,0.3]},own=m=>mine[m];
 const w1={keys,values:{v1:[0.1,null],v3:[0.4,0.5]}},w2={keys,values:{v2:[0.2,0.3],v4:[0.6,null]}};
 a.deepEqual(acceptWorkers([w1,w2],keys,own),[{i:0,m:"v3"},{i:1,m:"v4"}]);
 a.deepEqual(acceptWorkers([w1,null],keys,own),[{i:0,m:"v3"}]);
 a.deepEqual(acceptWorkers([null,w2],keys,own),[{i:1,m:"v4"}]);
 a.deepEqual(acceptWorkers([{...w1,values:{...w1.values,v1:[0.1000001,null]}},w2],keys,own),[{i:1,m:"v4"}]);
 a.deepEqual(acceptWorkers([w1,{...w2,keys:["a","c"]}],keys,own),[{i:0,m:"v3"}]);
 a.deepEqual(acceptWorkers([w1,{...w2,values:{v2:[0.2,0.3],v4:[0.6]}}],keys,own),[{i:0,m:"v3"}]);
 a.deepEqual(acceptWorkers([null,null],keys,own),[]);
});
test("with job state, fallback waits for a terminal worker and a final readback, and fails closed while active",async()=>{
 let now=t0;const opts={every:60000,sleep:async ms=>{now+=ms;},clock:()=>now,deadline:t0+3*60000,hardDeadline:t0+10*60000};
 // Active past the soft deadline, then completed: one final readback finds the late result (no duplicate scoring).
 let reads=0,polls=0;const late={read:async()=>(++reads>=6?Buffer.from(JSON.stringify({keys:["k"],values:{v4:[0.7]}})):null)};
 const r=await pollWorker(late,["v2","v4"],t0,{...opts,shard:{index:1,count:4},jobState:async(m,s)=>{a.deepEqual([m,s],[["v2","v4"],{index:1,count:4}]);return ++polls>=5?"completed":"active";}});
 a.deepEqual(r.values.v4,[0.7]);a.equal(now,t0+4*60000);
 // Completed with no result: fallback allowed (null) right away, before the soft deadline.
 now=t0;a.equal(await pollWorker({read:async()=>null},["v1","v3"],t0,{...opts,jobState:async()=>"completed"}),null);a.equal(now,t0);
 // Still active (or unknown) at the hard deadline: throw instead of scoring the shard here.
 for(const st of ["active",null]){now=t0;
  await a.rejects(pollWorker({read:async()=>null},["v2","v4"],t0,{...opts,shard:{index:2,count:4},jobState:async()=>st}),/snapshot_worker_still_active:worker \(v2,v4, 2\)/);
  a.ok(now>=t0+9*60000);}
 now=t0;await a.rejects(pollWorker({read:async()=>null},["v2","v4"],t0,{...opts,jobState:async()=>{throw Error("x");}}),/unknown/);
});
test("worker job states come from this run's job list, cached across pollers",async()=>{
 const {workerJobStates,jobName}=require("../scripts/challenger-pregame-snapshot.cjs");
 a.equal(jobName(["v2","v4"],{index:1,count:4}),"worker (v2,v4, 1)");a.equal(jobName(["v1","v3"]),"worker (v1,v3)");
 a.equal(workerJobStates({repo:"o/r",runId:"",token:"t"}),null);
 let calls=0,now=0;const client=async url=>{calls++;a.match(url,/\/repos\/o\/r\/actions\/runs\/9\/jobs\?per_page=100&page=1$/);
  return {ok:true,json:async()=>({total_count:3,jobs:[{name:"worker (v2,v4, 1)",status:"completed"},{name:"worker (v1,v3, 0)",status:"in_progress"},{name:"snapshot",status:"in_progress"}]})};};
 const st=workerJobStates({repo:"o/r",runId:"9",token:"t",client,clock:()=>now});
 a.deepEqual(await Promise.all([st(["v2","v4"],{index:1,count:4}),st(["v1","v3"],{index:0,count:4}),st(["v1","v3"],{index:3,count:4})]),["completed","active",null]);
 a.equal(calls,1);now=60000;await st(["v1","v3"],{index:0,count:4});a.equal(calls,2);
 const down=workerJobStates({repo:"o/r",runId:"9",token:"t",client:async()=>({ok:false,status:403}),clock:()=>now});a.equal(await down(["v1","v3"],{index:0,count:4}),null);
});
