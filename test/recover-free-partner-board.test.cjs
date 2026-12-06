"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {run}=require("../scripts/recover-free-partner-board.cjs");
const scheduled=require("../scripts/scheduled-direct-prizepicks-morning.cjs").run;
const at="2026-12-01T17:25:00Z",env={GITHUB_EVENT_NAME:"push",GITHUB_REF:"refs/heads/main",GITHUB_RUN_ATTEMPT:"1",GITHUB_RUN_ID:"12345"};
function fixture(){const m=new Map();let calls=0;const v={putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;},read:async k=>m.get(k)??null};return {m,calls:()=>calls,opts:{clock:()=>at,make:()=>v,pull:async l=>{calls++;return {rows:Array(l.minimumRows).fill(["restricted"]),receivedAt:at};}}};}
test("manual recovery preserves true timestamps and reuses verified archives",async()=>{const f=fixture();const r=await run(env,f.opts);a.equal(r.status,"all_partner_scopes_verified");a.equal(r.scheduledCaptureVerified,false);a.equal(f.calls(),3);a.equal(r.scopes.every(x=>x.archiveReadbackVerified),true);a.ok(!JSON.stringify(r).includes("restricted"));const again=await run({...env,GITHUB_RUN_ID:"56789"},f.opts);a.equal(again.status,"all_partner_scopes_verified");a.equal(f.calls(),3);a.ok(again.scopes.every(x=>x.status==="reused_verified_manual_scope"));});
test("verified original scheduled scopes are reused without additional requests",async()=>{const f=fixture();await scheduled({...env,GITHUB_EVENT_NAME:"schedule",GITHUB_EVENT_SCHEDULE:"3 17 * * *"},f.opts);const r=await run(env,f.opts);a.equal(f.calls(),3);
 // PR #641: NBA is collected by the primary Odds API workflow, so the scheduled direct run covers only NHL and NFL.
 // Verified scheduled scopes are reused without a new request; only the unscheduled NBA scope may be pulled (once).
 const by=Object.fromEntries(r.scopes.map(x=>[x.sport,x.status]));
 a.deepEqual(Object.keys(by).sort(),["NBA","NFL","NHL"]);
 a.equal(by.NHL,"reused_verified_scheduled_scope");a.equal(by.NFL,"reused_verified_scheduled_scope");a.equal(by.NBA,"verified_manual_scope");
 const again=await run({...env,GITHUB_RUN_ID:"99999"},f.opts);a.equal(f.calls(),3,"a second recovery run adds no requests");
 a.ok(again.scopes.every(x=>/^reused_verified/.test(x.status)));});
test("dated push cannot run on another day or non-main or rerun",async()=>{const f=fixture();for(const override of [{GITHUB_REF:"refs/heads/test"},{GITHUB_RUN_ATTEMPT:"2"},{GITHUB_EVENT_NAME:"pull_request"}])a.equal((await run({...env,...override},f.opts)).status,"outside_authorized_recovery");a.equal((await run(env,{...f.opts,clock:()=>"2026-12-02T17:25:00Z"})).status,"outside_authorized_recovery");a.equal(f.calls(),0);});
