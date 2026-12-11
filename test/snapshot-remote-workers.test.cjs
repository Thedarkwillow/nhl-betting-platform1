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
