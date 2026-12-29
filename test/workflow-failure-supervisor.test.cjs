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

// PR #1262 review: a paper calibration failure is cleared only by a later run of the same mode and Pacific date
// whose receipt proves completion. Dec 17 PT: a failed 03:50 grade was wrongly cleared by slot-09 freezes.
const cal=(o={})=>run({name:"Verified morning paper calibration",display_title:"Verified morning paper calibration (grade)",created_at:"2026-12-17T11:50:30Z",...o});
const ok=(id,mode,created_at,receipt)=>({id,display_title:"Verified morning paper calibration ("+mode+")",created_at,status:"completed",conclusion:"success",receipt});
const rc=(status,date,extra={})=>({kind:"public_morning_paper_calibration_receipt_v1",status,date,...extra});
test("calibration failures need a matching mode, assessment date and verified receipt",()=>{
 const at="2026-12-17T17:45:00Z",G="paper_grading_and_calibration_evaluated";
 // Unrelated freezes, even successful and verified, never clear a failed grade.
 a.equal(classify(cal(),[ok(2,"freeze","2026-12-17T17:20:00Z",rc("pregame_freeze_evaluated","2026-12-17",{slot:"09"}))],at),"genuine_failure");
 // A freeze that returned not_in_authorized_capture_window is not a completed freeze.
 const fz=cal({display_title:"Verified morning paper calibration (freeze)",created_at:"2026-12-17T17:19:00Z"});
 a.equal(classify(fz,[ok(3,"freeze","2026-12-17T17:30:00Z",rc("not_in_authorized_capture_window","2026-12-17",{slot:"09"}))],at),"genuine_failure");
 a.equal(classify(fz,[ok(3,"freeze","2026-12-17T17:30:00Z",rc("pregame_freeze_evaluated","2026-12-17",{slot:"09"}))],at),"recovered_by_later_run");
 // Intraday grading is not the daily grade, and vice versa.
 a.equal(classify(cal(),[ok(4,"grade-intraday","2026-12-17T12:30:00Z",rc("paper_intraday_grading_evaluated","2026-12-17"))],at),"genuine_failure");
 a.equal(classify(cal({display_title:"Verified morning paper calibration (grade-intraday)"}),[ok(4,"grade","2026-12-17T12:30:00Z",rc(G,"2026-12-17"))],at),"genuine_failure");
 // A matching grade with a verified receipt for the same Pacific date clears it; another date or no receipt does not.
 a.equal(classify(cal(),[ok(5,"grade","2026-12-17T17:40:00Z",rc(G,"2026-12-17"))],at),"recovered_by_later_run");
 a.equal(classify(cal(),[ok(5,"grade","2026-12-18T11:50:00Z",rc(G,"2026-12-18"))],"2026-12-18T12:00:00Z"),"stale_failure_not_acted_on");
 a.equal(classify(cal(),[ok(5,"grade","2026-12-17T17:40:00Z",null)],at),"genuine_failure");
 a.equal(classify(cal(),[ok(5,"grade","2026-12-17T17:40:00Z",rc(G,"2026-12-16"))],at),"genuine_failure");
 // Only a same-mode run counts as a pending retry; an unknown mode never clears.
 a.equal(classify(cal(),[{...ok(6,"freeze","2026-12-17T12:00:00Z"),status:"in_progress",conclusion:null}],at),"genuine_failure");
 a.equal(classify(cal(),[{...ok(6,"grade","2026-12-17T12:00:00Z"),status:"in_progress",conclusion:null}],at),"retry_pending");
 a.equal(classify(cal({display_title:"Verified morning paper calibration"}),[ok(5,"grade","2026-12-17T17:40:00Z",rc(G,"2026-12-17"))],at),"genuine_failure");
});
test("supervise reads the later run's receipt artifact before clearing a calibration failure",async()=>{
 const zlib=require("node:zlib"),{unzipOnly}=require("../scripts/workflow-failure-supervisor.cjs");
 const zip=(name,body)=>{// one deflated entry with a data descriptor, as upload-artifact writes it
  const d=zlib.deflateRawSync(body),n=Buffer.from(name),loc=Buffer.alloc(30),cen=Buffer.alloc(46),end=Buffer.alloc(22);
  loc.writeUInt32LE(0x04034b50,0);loc.writeUInt16LE(8,6);loc.writeUInt16LE(8,8);loc.writeUInt16LE(n.length,26);
  cen.writeUInt32LE(0x02014b50,0);cen.writeUInt16LE(8,10);cen.writeUInt32LE(d.length,20);cen.writeUInt32LE(body.length,24);cen.writeUInt16LE(n.length,28);cen.writeUInt32LE(0,42);
  const cOff=30+n.length+d.length;end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(46+n.length,12);end.writeUInt32LE(cOff,16);
  return Buffer.concat([loc,n,d,cen,n,end]);
 };
 const receipt=Buffer.from(JSON.stringify(rc("paper_grading_and_calibration_evaluated","2026-12-17"))+"\n");
 a.deepEqual(unzipOnly(zip("r.json",receipt)),receipt);
 const later=[{id:7,name:"Verified morning paper calibration",display_title:"Verified morning paper calibration (grade)",created_at:"2026-12-17T17:40:00Z",status:"completed",conclusion:"success"}];
 const calls=[],client=async(url,init={})=>{calls.push(url);
  if(url.includes("/runs?"))return {ok:true,status:200,json:async()=>({workflow_runs:later})};
  if(url.endsWith("/runs/7/artifacts?per_page=20"))return {ok:true,status:200,json:async()=>({artifacts:[{id:70,name:"morning-paper-calibration-receipt",expired:false}]})};
  if(url.endsWith("/artifacts/70/zip"))return {ok:true,status:200,arrayBuffer:async()=>zip("morning-paper-calibration-receipt.json",receipt)};
  return {ok:false,status:404};};
 const r=await supervise({SUPERVISED_RUN:JSON.stringify(cal()),GITHUB_TOKEN:"t"},{client,make:()=>store(),clock:()=>"2026-12-17T17:45:00Z",send:async()=>"confirmed"});
 a.equal(r.status,"recovered_by_later_run");a.equal(calls.filter(u=>u.includes("/dispatches")).length,0);
 const bad=async(url,init)=>url.endsWith("/zip")?{ok:false,status:410}:client(url,init);
 const r2=await supervise({SUPERVISED_RUN:JSON.stringify(cal()),GITHUB_TOKEN:"t"},{client:bad,make:()=>store(),clock:()=>"2026-12-17T17:45:00Z",send:async()=>"confirmed"});
 a.equal(r2.status,"genuine_failure");
});
test("readiness: a later green run of unknown mode never clears a failure and nothing is redispatched",async()=>{
 const R="Independent traditional context readiness",f=run({name:R,event:"workflow_dispatch",created_at:"2026-12-06T19:25:00Z"});
 const later=[{id:2,name:R,created_at:"2026-12-06T19:29:00Z",conclusion:"success",status:"completed"},{id:3,name:R,created_at:"2026-12-06T19:31:00Z",status:"queued"}];
 a.equal(classify(f,later,now),"genuine_failure");
 a.equal(classify({...f,created_at:"2026-12-06T10:00:00Z"},later,now),"stale_failure_not_acted_on");
 const calls=[],r=await supervise({SUPERVISED_RUN:JSON.stringify(f),GITHUB_TOKEN:"t"},{client:client(later,calls),make:()=>store(),clock:()=>now,send:async()=>"confirmed"});
 a.equal(r.status,"genuine_failure");a.equal(r.recovery,"not_applicable");a.equal(calls.filter(c=>c.method==="POST").length,0);
 a.deepEqual(Object.keys(r.alerts).sort(),["PrizePicks","Underdog"]);
});
