"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {acquire,complete,RECOVERY_MS}=require("../scripts/esports-prospective-r2-lock.cjs");
function fake(){const m=new Map();return {m,async read(k,o){if(!m.has(k)){if(o?.missingOk)return null;throw Error("missing");}return m.get(k);},async putIfAbsent(k,b){if(m.has(k))return false;m.set(k,b);return true;}};}
const rev="a".repeat(40),T0="2026-12-07T14:35:00.000Z";
test("first writer wins; a concurrent duplicate is refused while in progress",async()=>{
 const f=fake();
 const one=await acquire(f,"2026-12-07/06",{runId:"1",revision:rev,clock:()=>T0});
 a.equal(one.status,"lock_acquired");
 const two=await acquire(f,"2026-12-07/06",{runId:"2",revision:rev,clock:()=>"2026-12-07T14:40:00.000Z"});
 a.equal(two.status,"duplicate_prevented_in_progress");
});
test("a completed slot can never be run again, even after the recovery window",async()=>{
 const f=fake(),one=await acquire(f,"2026-12-07/09",{runId:"1",revision:rev,clock:()=>T0});
 await complete(f,one,{ok:true},{clock:()=>"2026-12-07T14:36:00.000Z"});
 const later=await acquire(f,"2026-12-07/09",{runId:"2",revision:rev,clock:()=>new Date(Date.parse(T0)+3*RECOVERY_MS).toISOString()});
 a.equal(later.status,"duplicate_prevented_already_completed");
});
test("a stale incomplete lock is recovered as a new immutable attempt without overwriting the first",async()=>{
 const f=fake(),one=await acquire(f,"2026-12-07/12",{runId:"1",revision:rev,clock:()=>T0});
 const firstBytes=f.m.get(one.key);
 const rec=await acquire(f,"2026-12-07/12",{runId:"2",revision:rev,clock:()=>new Date(Date.parse(T0)+RECOVERY_MS+1000).toISOString()});
 a.equal(rec.status,"lock_recovered");a.equal(rec.attempt,2);a.equal(f.m.get(one.key),firstBytes);
});
test("invalid scope, run id or revision is rejected and completion cannot precede the lock",async()=>{
 const f=fake();
 await a.rejects(acquire(f,"../x",{runId:"1",revision:rev}),/lock_input/);
 await a.rejects(acquire(f,"2026-12-07/06",{runId:"x",revision:rev}),/lock_input/);
 await a.rejects(acquire(f,"2026-12-07/06",{runId:"1",revision:"abc"}),/lock_input/);
 const l=await acquire(f,"2026-12-07/06",{runId:"1",revision:rev,clock:()=>T0});
 await a.rejects(complete(f,l,{},{clock:()=>"2026-12-07T14:00:00.000Z"}),/lock_clock/);
});
