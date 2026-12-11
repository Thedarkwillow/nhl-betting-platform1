"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {classify,supervise,auditFreezes,CRITICAL}=require("../scripts/workflow-failure-supervisor.cjs");
const now="2026-12-06T20:00:00Z";
const run=(o={})=>({id:1,name:"Paper grade performance summary",head_branch:"main",event:"schedule",conclusion:"failure",status:"completed",created_at:"2026-12-06T19:30:00Z",run_attempt:1,...o});
const store=()=>{const m=new Map();return {putIfAbsent:async(k,v)=>m.has(k)?false:(m.set(k,v),true),read:async(k,{missingOk}={})=>m.get(k)??null,_m:m};};
const client=(runs,calls=[])=>async(url,init={})=>{calls.push({url,method:init.method??"GET",body:init.body??null});
 if(init.method==="POST")return {status:204,ok:true};return {ok:true,status:200,json:async()=>({workflow_runs:runs})};};
test("cancelled, skipped, recovered and out-of-scope runs are never genuine failures",()=>{
 a.equal(classify(run({conclusion:"cancelled"}),[],now),"cancelled_not_a_failure");
 a.equal(classify(run({conclusion:"skipped"}),[],now),"skipped_not_a_failure");
 a.equal(classify(run({head_branch:"x"}),[],now),"out_of_scope");
 a.equal(classify(run({name:"Other"}),[],now),"not_critical");
 a.equal(classify(run(),[{id:2,created_at:"2026-12-06T19:40:00Z",conclusion:"success",status:"completed"}],now),"recovered_by_later_run");
 a.equal(classify(run(),[{id:2,created_at:"2026-12-06T19:40:00Z",status:"in_progress"}],now),"retry_pending");
 a.equal(classify(run({created_at:"2026-12-06T10:00:00Z"}),[],now),"stale_failure_not_acted_on");
 a.equal(classify(run(),[],now),"genuine_failure");
});
test("genuine failure redispatches once and alerts each platform once",async()=>{
 const calls=[],s=store(),sent=[],send=async(_a,_e,x)=>{sent.push(x);return "confirmed";};
 const env={SUPERVISED_RUN:JSON.stringify(run()),GITHUB_TOKEN:"t"};
 const r=await supervise(env,{client:client([run()],calls),make:()=>s,clock:()=>now,send});
 a.equal(r.status,"genuine_failure");a.equal(r.recovery,"redispatched_once");a.deepEqual(Object.keys(r.alerts).sort(),["PrizePicks","Underdog"]);
 a.equal(calls.filter(c=>c.method==="POST").length,1);
 const again=await supervise(env,{client:client([run()],calls),make:()=>s,clock:()=>now,send});
 a.equal(again.recovery,"already_attempted");a.equal(calls.filter(c=>c.method==="POST").length,1);
});
test("original capture workflows are alerted but never re-dispatched",async()=>{
 const calls=[],s=store(),r=await supervise({SUPERVISED_RUN:JSON.stringify(run({name:"Native Underdog morning roster research"})),GITHUB_TOKEN:"t"},
  {client:client([],calls),make:()=>s,clock:()=>now,send:async()=>"confirmed"});
 a.equal(r.recovery,"not_applicable");a.equal(calls.filter(c=>c.method==="POST").length,0);a.deepEqual(Object.keys(r.alerts),["Underdog"]);
});
test("calibration recovery freezes only inside its own capture hour",async()=>{
 const calls=[],s=store(),w=CRITICAL["Verified morning paper calibration"].file;
 await supervise({SUPERVISED_RUN:JSON.stringify(run({name:"Verified morning paper calibration"})),GITHUB_TOKEN:"t"},{client:client([],calls),make:()=>s,clock:()=>"2026-12-06T17:30:00Z",send:async()=>"confirmed"});
 const post=calls.find(c=>c.method==="POST");a.ok(post.url.endsWith(w+"/dispatches"));a.equal(JSON.parse(post.body).inputs.mode,"freeze");
 const calls2=[];await supervise({SUPERVISED_RUN:JSON.stringify(run({id:9,name:"Verified morning paper calibration"})),GITHUB_TOKEN:"t"},{client:client([],calls2),make:()=>store(),clock:()=>"2026-12-06T21:30:00Z",send:async()=>"confirmed"});
 a.equal(JSON.parse(calls2.find(c=>c.method==="POST").body).inputs.mode,"grade");
});
test("freeze audit reports missing receipts per platform and never backfills",async()=>{
 const s=store();await s.putIfAbsent("morning/paper-cal-v1/2026-12-06/09/NHL/scheduled/receipt.json",Buffer.from("{}"));
 const sent=[],r=await auditFreezes({AUDIT_SLOT:"09",AUDIT_DATE:"2026-12-06"},{make:()=>s,clock:()=>now,send:async(_a,_e,x)=>{sent.push(x);return "confirmed";}});
 a.equal(r.scopes.filter(x=>x.status==="freeze_receipt_present").length,1);
 a.deepEqual(sent.map(x=>x.platform).sort(),["PrizePicks","Underdog"]);
 a.match(sent[0].text,/nothing is backfilled/);
 await a.rejects(auditFreezes({AUDIT_SLOT:"12"},{make:()=>s,clock:()=>now}),/invalid_audit_scope/);
});

test("supervisor recovery claim passes real R2 key validation",async()=>{
 const {makeArchive}=require("../src/morning-r2-archive.cjs");
 const keys=[],archive=makeArchive({account:"a".repeat(32),bucket:"test-bucket",access:"a".repeat(16),secret:"b".repeat(32)},{client:async(url)=>{keys.push(new URL(url).pathname);return {ok:true,status:200};}});
 const r=await supervise({SUPERVISED_RUN:JSON.stringify(run()),GITHUB_TOKEN:"t"},{client:client([]),make:()=>archive,clock:()=>now,send:async()=>"confirmed"});
 a.equal(r.recovery,"redispatched_once");
 a.equal(keys.length,1);
 a.match(keys[0],/\/morning\/ops\/failure-recovery-v1\//);
});
