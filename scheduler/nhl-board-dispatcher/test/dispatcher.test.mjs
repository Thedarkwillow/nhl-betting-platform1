import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {pacificClock,chooseDispatch,dispatchTick,REPO,WORKFLOW} from "../src/index.mjs";
const token={GITHUB_DISPATCH_TOKEN:"fixture-do-not-log"};
const run=(at,{status="completed",conclusion="success",event="schedule"}={})=>({
 created_at:at,status,conclusion,event});
const client=(runs=[],calls=[],options={})=>async(url,init={})=>{
 calls.push({url,method:init.method||"GET",body:init.body||null});
 if(init.method==="POST")return {status:options.postStatus??204};
 return {ok:options.ok!==false,status:options.ok===false?503:200,
  json:async()=>({total_count:options.totalCount??runs.length,workflow_runs:runs})};
};
test("Cloudflare existing Worker cron covers Pacific DST/PST 6AM and 9AM while staying off peak",()=>{
 const config=JSON.parse(fs.readFileSync(new URL("../wrangler.jsonc",import.meta.url),"utf8"));
 assert.equal(config.name,"nhl-board-dispatcher");
 assert.deepEqual(config.triggers.crons,["5,15,25,35,45 13,14,15,16,17,18 * * *","20,40 0,1,2,3,4,5,6,7,8,9,10,11,12,18,19,20,21,22,23 * * *","7,37 * * * *","6,21,36,51 0,1,2,17,18,19,20,21,22,23 * * *","41 14,15,17,18 * * *"]);
 // The added evening and overnight ticks never land in the 05:00 to 10:59 Pacific capture and audit hours (PST or PDT).
 for(const h of [0,1,2,3,4,5,6,7,8,9,10,20,21])for(const d of ["2026-11-11","2026-07-08"]){const c=pacificClock(d+"T"+String(h).padStart(2,"0")+":20:00Z");assert.ok(c.hour<5||c.hour>10,d+" "+h);}
 assert.equal(pacificClock("2026-07-08T13:05:00Z").slot,"06:00");
 assert.equal(pacificClock("2026-07-08T16:05:00Z").slot,"09:00");
 assert.equal(pacificClock("2026-11-11T14:05:00Z").slot,"06:00");
 assert.equal(pacificClock("2026-11-11T17:05:00Z").slot,"09:00");
 assert.equal(pacificClock("2026-11-11T13:05:00Z").slot,null);
 assert.equal(pacificClock("2026-11-11T18:05:00Z").slot,null);
 assert.equal(REPO,"Thedarkwillow/nhl-betting-platform1");
 assert.equal(WORKFLOW,"public-private-nhl-nfl-0900.yml");
});
test("external 6AM POST always targets PUBLIC workflow with real-mode 06, never provider",async()=>{
 const calls=[],d=await dispatchTick({env:token,now:new Date("2026-11-11T14:05:00Z"),
  client:client([],calls)});
 assert.equal(d.decision,"dispatched");
 assert.equal(d.slot,"06:00");
 assert.equal(d.providerRequests,0);
 assert.equal(calls.length,2);
 assert.match(calls[0].url,/Thedarkwillow\/nhl-betting-platform1\/actions\/workflows\/public-private-nhl-nfl-0900\.yml\/runs/);
 assert.equal(calls[1].method,"POST");
 assert.deepEqual(JSON.parse(calls[1].body),{ref:"main",inputs:{mode:"capture_0600"}});
 assert.doesNotMatch(JSON.stringify(d),/fixture-do-not-log/);
});
test("9AM private-minute-exhausted workflows are never triggered",async()=>{
 const calls=[],d=await dispatchTick({env:token,now:"2026-11-11T17:05:00Z",
  client:client([],calls)});
 assert.equal(d.slot,"09:00");
 assert.deepEqual(JSON.parse(calls[1].body).inputs,{mode:"capture_0900"});
 assert.doesNotMatch(calls[1].url,/nhl-bounded-daily-pregame-freeze/);
});
test("skip duplicate still active capture, but an older stalled native queued schedule will NOT block independent dispatch",()=>{
 const opts={at:"2026-11-11T14:15:00Z",slot:"06:00",day:"2026-11-11"};
 assert.equal(chooseDispatch([run("2026-11-11T14:12:00Z",{status:"queued"})],opts).decision,"active_recent_dispatch");
 assert.equal(chooseDispatch([run("2026-11-11T14:05:00Z",{status:"queued"})],opts).decision,"dispatch");
 assert.equal(chooseDispatch([run("2026-11-11T14:05:00Z",{status:"in_progress"})],opts).decision,"already_capturing");
 assert.equal(chooseDispatch([run("2026-11-11T14:05:00Z",{status:"queued",event:"workflow_dispatch"})],opts).decision,"active_recent_dispatch");
});
test("green workflow is not verified app/source capture: bounded independent retry plus cooldown",()=>{
 const opts={at:"2026-11-11T14:35:00Z",slot:"06:00",day:"2026-11-11"};
 assert.equal(chooseDispatch([run("2026-11-11T14:05:00Z",{status:"completed",conclusion:"success",event:"workflow_dispatch"})],opts).decision,"dispatch");
 assert.equal(chooseDispatch([run("2026-11-11T14:30:00Z",{event:"workflow_dispatch"})],opts).decision,"retry_cooldown");
 const four=Array.from({length:4},(_,i)=>run("2026-11-11T14:"+String(i*10+5).padStart(2,"0")+":00Z",
   {event:"workflow_dispatch",conclusion:"failure"}));
 assert.equal(chooseDispatch(four,opts).decision,"bounded_attempt_limit");
});
test("Cloudflare outside actual 6/9 Pacific never accesses GitHub or provider",async()=>{
 const calls=[],d=await dispatchTick({env:token,now:"2026-11-11T22:05:00Z",
 client:client([],calls)});
 assert.equal(d.decision,"outside_original_morning_hour");
 assert.equal(calls.length,0);
});
test("missing Cloudflare secret, API failure, truncated run pagination, and 403 POST fail closed",async()=>{
 const at="2026-11-11T14:05:00Z";
 await assert.rejects(()=>dispatchTick({env:{},now:at,client:client()}),/not configured/);
 await assert.rejects(()=>dispatchTick({env:token,now:at,client:client([],[],{ok:false})}),/HTTP 503/);
 await assert.rejects(()=>dispatchTick({env:token,now:at,client:client([],[],{totalCount:101})}),/truncated/);
 await assert.rejects(()=>dispatchTick({env:token,now:at,client:client([],[],{postStatus:403})}),/HTTP 403/);
});

test("PickFinder is refused before any GitHub read or dispatch",async()=>{
 const calls=[];
 await assert.rejects(()=>dispatchTick({env:token,now:"2026-11-29T14:05:00Z",workflow:"pickfinder-premium-hosted.yml",client:client([],calls)}),/Unsupported workflow/);
 assert.deepEqual(calls,[]);
});

test("active independent dispatch targets public collectors with date/slot/attempt inputs, not retired private or PickFinder",async()=>{const {ACTIVE_WORKFLOWS}=await import("../src/index.mjs");assert.deepEqual(Object.keys(ACTIVE_WORKFLOWS),["scheduled-direct-prizepicks-morning.yml","native-underdog-morning-identity.yml","odds-dfs-board-recovery.yml"]);for(const workflow of Object.keys(ACTIVE_WORKFLOWS)){const calls=[];const result=await dispatchTick({env:token,now:"2026-12-05T14:15:00Z",workflow,client:client([],calls)});assert.equal(result.decision,"dispatched");assert.ok(calls[1].url.includes(workflow));const inputs=JSON.parse(calls[1].body).inputs;assert.equal(inputs.external_date,"2026-12-05");assert.equal(inputs.external_slot,"06");assert.ok(ACTIVE_WORKFLOWS[workflow].includes(Number(inputs.external_attempt)));assert.equal(result.originalCaptureVerified,false);}});

test("late recovery is separate, after the original hour and once per window",async()=>{const {lateTick,LATE_WORKFLOW}=await import("../src/index.mjs");const calls=[];const at="2026-12-05T15:05:00Z";const x=await lateTick({env:token,now:at,client:client([],calls)});assert.equal(x.decision,"late_dispatch_accepted");assert.ok(calls[1].url.includes(LATE_WORKFLOW));assert.deepEqual(JSON.parse(calls[1].body).inputs,{recovery_date:"2026-12-05",recovery_slot:"06"});const duplicate=[];assert.equal((await lateTick({env:token,now:"2026-12-05T15:15:00Z",client:client([run(at,{event:"workflow_dispatch"})],duplicate)})).decision,"late_dispatch_already_exists");assert.equal(duplicate.length,1);assert.equal((await lateTick({env:token,now:"2026-12-05T14:05:00Z",client:client([],[])})).decision,"outside_late_recovery_hour");});

test("pre-capture context refresh runs once per Pacific hour, across DST, and never fetches props",async()=>{
 const {contextTick,chooseContextDispatch}=await import("../src/index.mjs");
 const wf="independent-current-context-readiness.yml";
 // 04:20 Pacific in PST (12:20Z) and PDT (11:20Z); 05:20 Pacific is outside the context hours.
 for(const at of ["2026-12-07T12:20:00Z","2026-07-08T11:20:00Z"]){
  const calls=[],x=await contextTick({env:token,now:at,client:client([],calls),workflow:wf});
  assert.equal(x.decision,"context_dispatched");assert.equal(x.providerRequests,0);
  assert.equal(calls[1].method,"POST");assert.match(calls[1].url,/independent-current-context-readiness\.yml\/dispatches/);
 }
 assert.equal((await contextTick({env:token,now:"2026-12-07T13:20:00Z",client:client([],[]),workflow:wf})).decision,"outside_context_hour");
 const at="2026-12-07T12:40:00Z",day="2026-12-07";
 assert.equal(chooseContextDispatch([run("2026-12-07T12:20:00Z",{status:"in_progress"})],{at,day,hour:4}).decision,"context_already_running");
 assert.equal(chooseContextDispatch([run("2026-12-07T12:05:00Z",{event:"schedule"})],{at,day,hour:4}).decision,"context_already_current");
 const three=[5,10,15].map(m=>run("2026-12-07T12:"+String(m).padStart(2,"0")+":00Z",{event:"workflow_dispatch",conclusion:"failure"}));
 assert.equal(chooseContextDispatch(three,{at,day,hour:4}).decision,"context_attempt_limit");
 await assert.rejects(contextTick({env:token,now:at,client:client([],[]),workflow:"unrelated.yml"}),/Unsupported/);
});
test("freeze audit is dispatched once per late hour with the Pacific date and slot",async()=>{
 const {auditTick}=await import("../src/index.mjs");
 const calls=[],x=await auditTick({env:token,now:"2026-12-07T15:25:00Z",client:client([],calls)});
 assert.equal(x.decision,"freeze_audit_dispatched");
 assert.deepEqual(JSON.parse(calls[1].body).inputs,{mode:"audit",audit_date:"2026-12-07",audit_slot:"06"});
 const dup=[],y=await auditTick({env:token,now:"2026-12-07T15:40:00Z",client:client([run("2026-12-07T15:25:00Z",{event:"workflow_dispatch"})],dup)});
 assert.equal(y.decision,"freeze_audit_already_exists");assert.equal(dup.length,1);
 assert.equal((await auditTick({env:token,now:"2026-12-07T15:05:00Z",client:client([],[])})).decision,"outside_freeze_audit_hour");
});
test("NHL special-teams collection is dispatched only outside the protected window, once per hour",async()=>{
 const {contextTick}=await import("../src/index.mjs");
 const wf="nhl-special-teams-collection.yml";
 const calls=[],x=await contextTick({env:token,now:"2026-12-07T19:20:00Z",client:client([],calls),workflow:wf});
 assert.equal(x.decision,"context_dispatched");assert.match(calls[1].url,/nhl-special-teams-collection\.yml\/dispatches/);
 assert.equal((await contextTick({env:token,now:"2026-12-07T12:20:00Z",client:client([],[]),workflow:wf})).decision,"outside_context_hour");
 assert.equal((await contextTick({env:token,now:"2026-12-07T19:40:00Z",client:client([run("2026-12-07T19:21:00Z",{event:"workflow_dispatch"})],[]),workflow:wf})).decision,"context_already_current");
});

test("scheduled workflows never use capture or audit hours; grading is dispatched in grade mode and only real grading runs count",async()=>{
 const {CONTEXT_WORKFLOWS,RESERVED_HOURS,contextTick}=await import("../src/index.mjs");
 for(const [w,hours] of Object.entries(CONTEXT_WORKFLOWS))for(const h of hours)assert.ok(!RESERVED_HOURS.includes(h),w+" uses reserved hour "+h);
 const wf="morning-paper-calibration.yml",at="2026-12-08T09:20:00Z"; // 01:20 Pacific (PST)
 const calls=[],x=await contextTick({env:token,now:at,client:client([],calls),workflow:wf});
 assert.equal(x.decision,"context_dispatched");assert.deepEqual(JSON.parse(calls[1].body).inputs,{mode:"grade"});
 // An unrelated workflow_run success in the same hour does not satisfy grading; a dispatched one does.
 const other=await contextTick({env:token,now:at,client:client([run("2026-12-08T09:05:00Z",{event:"workflow_run"})],[]),workflow:wf});
 assert.equal(other.decision,"context_dispatched");
 const done=await contextTick({env:token,now:"2026-12-08T09:40:00Z",client:client([run("2026-12-08T09:21:00Z",{event:"workflow_dispatch"})],[]),workflow:wf});
 assert.equal(done.decision,"context_already_current");
 // Weather refresh at 03:20 Pacific in PST and PDT.
 for(const t of ["2026-12-08T11:20:00Z","2026-07-08T10:20:00Z"])assert.equal((await contextTick({env:token,now:t,client:client([],[]),workflow:"morning-nfl-weather-evidence.yml"})).decision,"context_dispatched");
 // V5 evaluation backup at 12:20 and 19:20 Pacific; a run already in that hour (e.g. the 20:00 UTC cron) suffices.
 for(const t of ["2026-12-13T20:20:00Z","2026-12-14T03:20:00Z","2026-07-08T19:20:00Z"])assert.equal((await contextTick({env:token,now:t,client:client([],[]),workflow:"challenger-v5-evaluation.yml"})).decision,"context_dispatched");
 assert.equal((await contextTick({env:token,now:"2026-12-13T20:40:00Z",client:client([run("2026-12-13T20:02:00Z",{event:"schedule"})],[]),workflow:"challenger-v5-evaluation.yml"})).decision,"context_already_current");
 assert.equal((await contextTick({env:token,now:"2026-12-13T18:20:00Z",client:client([],[]),workflow:"challenger-v5-evaluation.yml"})).decision,"outside_context_hour");
});

test("a dispatch GitHub never starts stops blocking after 30 minutes but still counts as an attempt",async()=>{
 const {chooseContextDispatch}=await import("../src/index.mjs");
 const q=(at)=>({created_at:at,status:"queued",conclusion:null,event:"workflow_dispatch"});
 const day="2026-12-07",hour=11;
 assert.equal(chooseContextDispatch([q("2026-12-07T19:20:57Z")],{at:"2026-12-07T19:40:00Z",day,hour}).decision,"context_already_running");
 assert.equal(chooseContextDispatch([q("2026-12-07T19:05:00Z")],{at:"2026-12-07T19:40:00Z",day,hour}).decision,"dispatch");
 assert.equal(chooseContextDispatch([q("2026-12-07T19:00:00Z"),q("2026-12-07T19:01:00Z"),q("2026-12-07T19:02:00Z")],{at:"2026-12-07T19:40:00Z",day,hour}).decision,"context_attempt_limit");
 assert.equal(chooseContextDispatch([{created_at:"2026-12-07T19:00:00Z",status:"in_progress",event:"workflow_dispatch"}],{at:"2026-12-07T19:50:00Z",day,hour}).decision,"context_already_running");
});

test("pre-capture readiness dispatches once at 05:25-05:35 and 08:25-08:35 Pacific in capture mode",async()=>{
 const {readinessTick}=await import("../src/index.mjs");
 const calls=[];const client=async(url,opts={})=>{calls.push({url,opts});if(!opts.method)return {ok:true,status:200,json:async()=>({total_count:0,workflow_runs:[]})};return {ok:true,status:204};};
 const env={GITHUB_TOKEN:"x",GITHUB_DISPATCH_TOKEN:"x"};
 const r=await readinessTick({env,now:new Date("2026-12-10T13:27:00Z"),client});assert.equal(r.decision,"readiness_dispatched");
 assert.match(calls.at(-1).opts.body,/"mode":"capture"/);
 assert.equal((await readinessTick({env,now:new Date("2026-12-10T13:50:00Z"),client})).decision,"outside_readiness_slot");
 assert.equal((await readinessTick({env,now:new Date("2026-12-10T14:27:00Z"),client})).decision,"outside_readiness_slot");
});

test("sportsbook pre-capture dispatches once at 05:33-05:46 and 08:33-08:46 Pacific",async()=>{
 const {sportsbookTick}=await import("../src/index.mjs");
 const calls=[];const client=async(url,opts={})=>{calls.push({url,opts});if(!opts.method)return {ok:true,status:200,json:async()=>({total_count:0,workflow_runs:[]})};return {ok:true,status:204};};
 const env={GITHUB_TOKEN:"x",GITHUB_DISPATCH_TOKEN:"x"};
 assert.equal((await sportsbookTick({env,now:new Date("2026-12-10T13:35:00Z"),client})).decision,"sportsbook_dispatched");
 assert.match(calls.at(-1).url,/sportsbook-precapture-prices\.yml\/dispatches$/);
 assert.equal((await sportsbookTick({env,now:new Date("2026-12-10T13:50:00Z"),client})).decision,"outside_sportsbook_slot");
 assert.equal((await sportsbookTick({env,now:new Date("2026-12-10T16:45:00Z"),client})).decision,"sportsbook_dispatched");
});

test("Sunday NFL context refresh dispatches once at 08:28-08:36 Pacific on Sundays only",async()=>{
 const {sundayContextTick}=await import("../src/index.mjs");
 const calls=[];const client=async(url,opts={})=>{calls.push({url,opts});if(!opts.method)return {ok:true,status:200,json:async()=>({total_count:0,workflow_runs:[]})};return {ok:true,status:204};};
 const env={GITHUB_TOKEN:"x",GITHUB_DISPATCH_TOKEN:"x"};
 assert.equal((await sundayContextTick({env,now:new Date("2026-12-13T16:35:00Z"),client})).decision,"sunday_context_dispatched");
 assert.match(calls.at(-1).url,/nfl-sunday-context-refresh\.yml\/dispatches$/);
 assert.equal((await sundayContextTick({env,now:new Date("2026-12-12T16:35:00Z"),client})).decision,"outside_sunday_context_slot");
 assert.equal((await sundayContextTick({env,now:new Date("2026-12-13T16:45:00Z"),client})).decision,"outside_sunday_context_slot");
});

test("snapshot backup respects Pacific slots and suppresses active or already successful runs",async()=>{
 const {snapshotTick,SNAPSHOT_WORKFLOW}=await import("../src/index.mjs");
 for(const at of ["2026-12-11T15:45:00Z","2026-07-08T14:45:00Z","2026-12-11T18:45:00Z","2026-07-08T17:45:00Z"]){
  const calls=[];assert.equal((await snapshotTick({env:token,now:at,client:client([],calls)})).decision,"snapshot_backup_dispatched");assert.ok(calls[1].url.includes(SNAPSHOT_WORKFLOW));
  const prior={...run(at,{status:"in_progress"}),head_branch:"main"};
  assert.equal((await snapshotTick({env:token,now:at,client:client([prior])})).decision,"snapshot_active");
  assert.equal((await snapshotTick({env:token,now:at,client:client([{...prior,status:"completed",conclusion:"success"}])})).decision,"snapshot_existing_attempt");
 }
 const calls=[];assert.equal((await snapshotTick({env:token,now:"2026-12-11T15:35:00Z",client:client([],calls)})).decision,"outside_snapshot_slot");assert.equal(calls.length,0);
});
test("10:45 PT snapshot queues behind a long 07:45 run but never displaces a waiting run",async()=>{
 const {snapshotTick}=await import("../src/index.mjs");
 const at="2026-12-16T18:46:00Z",morning={...run("2026-12-16T15:45:35Z",{status:"in_progress",conclusion:null,event:"workflow_dispatch"}),head_branch:"main"};
 const calls=[];assert.equal((await snapshotTick({env:token,now:at,client:client([morning],calls)})).decision,"snapshot_backup_queued_behind_active");
 assert.equal(calls.filter(c=>c.method==="POST").length,1);assert.deepEqual(JSON.parse(calls.at(-1).body),{ref:"main"});
 for(const status of ["pending","queued","waiting","requested"]){
  const waiting={...run("2026-12-16T18:45:10Z",{status,conclusion:null}),head_branch:"main"},c2=[];
  assert.equal((await snapshotTick({env:token,now:at,client:client([morning,waiting],c2)})).decision,"snapshot_waiting");
  assert.equal(c2.filter(c=>c.method==="POST").length,0);
 }
 const ours={...run("2026-12-16T18:46:01Z",{status:"pending",conclusion:null,event:"workflow_dispatch"}),head_branch:"main"};
 assert.equal((await snapshotTick({env:token,now:"2026-12-16T18:50:00Z",client:client([morning,ours])})).decision,"snapshot_waiting");
 const started={...ours,status:"in_progress"};
 assert.equal((await snapshotTick({env:token,now:"2026-12-16T18:50:00Z",client:client([started])})).decision,"snapshot_active");
 const other={...morning,head_branch:"feature"},c3=[];
 assert.equal((await snapshotTick({env:token,now:at,client:client([other],c3)})).decision,"snapshot_backup_dispatched");
 assert.equal((await snapshotTick({env:token,now:"2026-12-16T17:46:00Z",client:client([morning])})).decision,"outside_snapshot_slot");
});

test("holds backup runs at quarter-hour slots in PST and PDT, never inside capture protection",async()=>{
 const {holdsTick,holdsSlot,HOLDS_WORKFLOW}=await import("../src/index.mjs");
 for(const [day,offset] of [["2026-12-11",8],["2026-07-08",7]]){
  for(let h=10;h<=18;h++)for(const m of [6,21,36,51]){
   const at=new Date(Date.parse(day+"T00:00:00Z")+(h+offset)*3600000+m*60000),calls=[];
   const x=await holdsTick({env:token,now:at,client:client([],calls)});
   assert.equal(x.decision,h===10&&m<41?"outside_holds_slot":"holds_backup_dispatched");
   assert.equal(calls.length,h===10&&m<41?0:2);
   if(calls.length)assert.ok(calls[1].url.includes(HOLDS_WORKFLOW));
  }
  assert.equal(holdsSlot(new Date(Date.parse(day+"T00:00:00Z")+(10+offset)*3600000+41*60000)),"10:41");
  assert.equal(holdsSlot(new Date(Date.parse(day+"T00:00:00Z")+(7+offset)*3600000+41*60000)),"07:41");
  for(const [h,m] of [[7,40],[7,36],[7,51],[8,41],[9,41],[6,41],[5,51]])assert.equal(holdsSlot(new Date(Date.parse(day+"T00:00:00Z")+(h+offset)*3600000+m*60000)),null);
 }
});
test("holds backup blocks active work, native success, duplicate dispatch and truncated evidence",async()=>{
 const {holdsTick}=await import("../src/index.mjs"),at="2026-12-11T19:21:00Z";
 const r=(t,props)=>({...run(t,props),head_branch:"main"});
 for(const [rows,expected] of [[ [r("2026-12-11T19:20:00Z",{})],"holds_existing_attempt"],[[r("2026-12-11T19:06:00Z",{status:"in_progress"})],"holds_active"],[[r("2026-12-11T19:20:30Z",{event:"workflow_dispatch",conclusion:"failure"})],"holds_existing_attempt"]]){
  const calls=[];assert.equal((await holdsTick({env:token,now:at,client:client(rows,calls)})).decision,expected);assert.equal(calls.length,1);
 }
 await assert.rejects(()=>holdsTick({env:token,now:at,client:client([],[],{totalCount:101})}),/truncated/);
});

test("Elite Strikers backup dispatches delivery only outside protected windows, with dedup and fail-closed listing",async()=>{
 const {discordTick,DISCORD_WORKFLOW}=await import("../src/index.mjs");
 const at="2026-12-11T22:21:00Z",calls=[];
 assert.equal((await discordTick({env:token,now:at,client:client([],calls)})).decision,"discord_backup_dispatched");
 assert.ok(calls[1].url.includes(DISCORD_WORKFLOW));assert.deepEqual(JSON.parse(calls[1].body).inputs,{mode:"deliver"});
 for(const tm of ["2026-12-11T14:01:00Z","2026-12-11T17:01:00Z","2026-07-08T13:01:00Z","2026-07-08T16:01:00Z"]){
  const c=[];assert.equal((await discordTick({env:token,now:tm,client:client([],c)})).decision,"discord_protected_window");assert.equal(c.length,0);
 }
 const r=(t,props)=>({...run(t,props),head_branch:"main"});
 for(const [rows,expected] of [[[r("2026-12-11T22:15:00Z",{status:"in_progress"})],"discord_active"],[[r("2026-12-11T22:00:00Z",{})],"discord_recent_success"],[[r("2026-12-11T22:12:00Z",{event:"workflow_dispatch",conclusion:"failure"})],"discord_recent_attempt"]]){
  const c=[];assert.equal((await discordTick({env:token,now:at,client:client(rows,c)})).decision,expected);assert.equal(c.length,1);
 }
 await assert.rejects(()=>discordTick({env:token,now:at,client:client([],[],{totalCount:101})}),/truncated/);
});

// Prior-night finals recovery must run before the primary morning grade, across both Pacific offsets.
test("finals recovery backup runs at 02 Pacific before grading and deduplicates",async()=>{
 const {contextTick}=await import("../src/index.mjs"),workflow="independent-traditional-history-validation.yml";
 for(const at of ["2026-12-12T10:20:00Z","2026-07-08T09:20:00Z"]){
  const calls=[];const result=await contextTick({env:token,now:at,client:client([],calls),workflow});
  assert.equal(result.decision,"context_dispatched");assert.equal(result.providerRequests,0);
  assert.match(calls[1].url,/independent-traditional-history-validation\.yml\/dispatches$/);
  const seen=run(new Date(Date.parse(at)-60000).toISOString(),{event:"workflow_dispatch"});
  assert.equal((await contextTick({env:token,now:at,client:client([seen],[]),workflow})).decision,"context_already_current");
 }
 for(const at of ["2026-12-12T09:20:00Z","2026-12-12T11:20:00Z","2026-12-12T14:20:00Z","2026-12-12T17:20:00Z"]){
  const calls=[];assert.equal((await contextTick({env:token,now:at,client:client([],calls),workflow})).decision,"outside_context_hour");assert.equal(calls.length,0);
 }
});
test("NFL Sunday 09:15 holds run is the only window exception, once per day, PST and PDT",async()=>{
 const {nflWindowHoldsTick,NFL_WINDOW_HOLDS_INPUT}=await import("../src/index.mjs");
 // Sunday 2026-12-13 09:15 PST = 17:15Z; Sunday 2026-07-12 09:15 PDT = 16:15Z.
 for(const at of ["2026-12-13T17:15:00Z","2026-07-12T16:15:00Z"]){
  const calls=[],x=await nflWindowHoldsTick({env:token,now:at,client:client([],calls)});
  assert.equal(x.decision,"nfl_window_holds_dispatched");
  const post=calls.find(c=>c.method==="POST");
  assert.match(post.url,/context-holds\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(post.body),{ref:"main",inputs:{window_exception:NFL_WINDOW_HOLDS_INPUT}});
 }
 // Not Sunday, wrong minute, or wrong hour: no request at all.
 for(const at of ["2026-12-12T17:15:00Z","2026-12-13T17:05:00Z","2026-12-13T17:25:00Z","2026-12-13T16:15:00Z","2026-12-13T18:15:00Z"]){
  const calls=[];assert.equal((await nflWindowHoldsTick({env:token,now:at,client:client([],calls)})).decision,"outside_nfl_window_holds_slot");assert.equal(calls.length,0);
 }
 // Second tick in the same slot sees the first dispatch and stops.
 const calls=[],prior=[{...run("2026-12-13T17:15:20Z",{event:"workflow_dispatch"})}];
 assert.equal((await nflWindowHoldsTick({env:token,now:"2026-12-13T17:16:00Z",client:client(prior,calls)})).decision,"nfl_window_holds_already_dispatched");
 assert.equal(calls.filter(c=>c.method==="POST").length,0);
 await assert.rejects(()=>nflWindowHoldsTick({env:token,now:"2026-12-13T17:15:00Z",client:client([],[],{totalCount:101})}),/truncated/);
});
test("esports new-prop watch: own :07/:37 cron, skips windows, suppresses duplicates, dispatches main",async()=>{
 const {esportsWatchTick,ESPORTS_WATCH_WORKFLOW,ESPORTS_WATCH_CRON}=await import("../src/index.mjs");
 const config=JSON.parse(fs.readFileSync(new URL("../wrangler.jsonc",import.meta.url),"utf8").replace(/^\s*\/\/.*$/gm,""));
 assert.ok(config.triggers.crons.includes(ESPORTS_WATCH_CRON));
 assert.ok(config.triggers.crons.length<=5);
 const at=new Date("2026-12-15T01:07:00Z");// 17:07 PT
 const main=(created_at,o={})=>({created_at,head_branch:"main",status:"completed",conclusion:"success",event:"workflow_dispatch",...o});
 let calls=[];
 assert.equal((await esportsWatchTick({env:token,now:at,client:client([],calls)})).decision,"esports_watch_dispatched");
 assert.equal(calls.length,2);assert.match(calls[1].url,new RegExp(ESPORTS_WATCH_WORKFLOW+"/dispatches$"));
 assert.deepEqual(JSON.parse(calls[1].body),{ref:"main"});
 calls=[];assert.equal((await esportsWatchTick({env:token,now:at,client:client([main("2026-12-15T00:52:00Z")],calls)})).decision,"esports_watch_recent");assert.equal(calls.length,1);
 calls=[];assert.equal((await esportsWatchTick({env:token,now:at,client:client([main("2026-12-15T00:37:00Z",{status:"in_progress",conclusion:null})],calls)})).decision,"esports_watch_active");
 calls=[];assert.equal((await esportsWatchTick({env:token,now:at,client:client([main("2026-12-15T00:37:00Z")],calls)})).decision,"esports_watch_dispatched");
 for(const tm of ["2026-12-15T13:50:00Z","2026-12-15T15:37:00Z","2026-12-15T16:50:00Z","2026-12-15T18:37:00Z"]){
  const c=[];assert.equal((await esportsWatchTick({env:token,now:new Date(tm),client:client([],c)})).decision,"esports_watch_protected_window");assert.equal(c.length,0);
 }
 assert.equal((await esportsWatchTick({env:token,now:new Date("2026-12-15T18:41:00Z"),client:client([],[])})).decision,"esports_watch_dispatched");
});
test("calibration freeze backup: only same-slot freeze runs count; native freezes are guarded; :35 retry once",async()=>{
 const {calibrationTick,CALIBRATION_WORKFLOW}=await import("../src/index.mjs");
 const T="Verified morning paper calibration";
 const r=(created_at,o={})=>({created_at,head_branch:"main",status:"completed",conclusion:"success",event:"workflow_dispatch",display_title:T+" (grade)",...o});
 const ext=(day,slot,att,o={})=>r(o.created_at??"2026-12-17T14:25:21Z",{display_title:T+" external "+day+" "+slot+" "+att+" (freeze)",...o});
 const at=new Date("2026-12-17T14:25:20Z"),at35=new Date("2026-12-17T14:35:20Z");// 06:25 and 06:35 PST
 let calls=[];
 assert.equal((await calibrationTick({env:token,now:at,client:client([],calls)})).decision,"calibration_freeze_dispatched");
 assert.match(calls[1].url,new RegExp(CALIBRATION_WORKFLOW+"/dispatches$"));
 assert.deepEqual(JSON.parse(calls[1].body),{ref:"main",inputs:{mode:"freeze",external_date:"2026-12-17",external_slot:"06",external_attempt:"25"}});
 // Review cases: a successful scheduled grade or a dispatched diagnose in the hour must not suppress the backup.
 assert.equal((await calibrationTick({env:token,now:at,client:client([r("2026-12-17T14:19:01Z",{event:"schedule",display_title:T+" (grade)"})],[])})).decision,"calibration_freeze_dispatched");
 assert.equal((await calibrationTick({env:token,now:at,client:client([r("2026-12-17T14:19:01Z",{display_title:T+" (diagnose)"})],[])})).decision,"calibration_freeze_dispatched");
 // Archive wakes (workflow_run) and manual freezes without external inputs don't certify the slot.
 assert.equal((await calibrationTick({env:token,now:at,client:client([r("2026-12-17T14:15:00Z",{event:"workflow_run",display_title:T+" (freeze)"}),r("2026-12-17T14:16:00Z",{display_title:T+" (freeze)"})],[])})).decision,"calibration_freeze_dispatched");
 // Native freeze: success suppresses; in progress is guarded at :25 and at :35.
 assert.equal((await calibrationTick({env:token,now:at,client:client([r("2026-12-17T14:19:01Z",{event:"schedule",display_title:T+" (freeze)"})],[])})).decision,"calibration_native_freeze_ran");
 const running=r("2026-12-17T14:19:01Z",{event:"schedule",display_title:T+" (freeze)",status:"in_progress",conclusion:null});
 assert.equal((await calibrationTick({env:token,now:at,client:client([running],[])})).decision,"calibration_native_freeze_active");
 assert.equal((await calibrationTick({env:token,now:at35,client:client([running],[])})).decision,"calibration_native_freeze_active");
 // A native freeze from the previous hour (e.g. a late 05:19 run) doesn't count for this slot.
 assert.equal((await calibrationTick({env:token,now:at,client:client([r("2026-12-17T13:59:00Z",{event:"schedule",display_title:T+" (freeze)"})],[])})).decision,"calibration_freeze_dispatched");
 // Backup attempts: success or active suppresses; a failed :25 allows one :35 retry; then stop.
 assert.equal((await calibrationTick({env:token,now:at35,client:client([ext("2026-12-17","06","25")],[])})).decision,"calibration_dispatch_current");
 assert.equal((await calibrationTick({env:token,now:at35,client:client([ext("2026-12-17","06","25",{status:"in_progress",conclusion:null})],[])})).decision,"calibration_dispatch_current");
 calls=[];assert.equal((await calibrationTick({env:token,now:at35,client:client([ext("2026-12-17","06","25",{conclusion:"failure"})],calls)})).decision,"calibration_freeze_dispatched");
 assert.equal(JSON.parse(calls[1].body).inputs.external_attempt,"35");
 assert.equal((await calibrationTick({env:token,now:at35,client:client([ext("2026-12-17","06","25",{conclusion:"failure"}),ext("2026-12-17","06","35",{conclusion:"failure",created_at:"2026-12-17T14:35:01Z"})],[])})).decision,"calibration_attempt_used");
 // A second tick inside the :25 window after a failed :25 attempt doesn't spend another attempt.
 assert.equal((await calibrationTick({env:token,now:new Date("2026-12-17T14:30:00Z"),client:client([ext("2026-12-17","06","25",{conclusion:"failure"})],[])})).decision,"calibration_attempt_used");
 assert.equal((await calibrationTick({env:token,now:new Date("2026-12-17T17:25:10Z"),client:client([ext("2026-12-17","06","25")],[])})).decision,"calibration_freeze_dispatched");// 09:25 PST, other slot
 for(const t of ["2026-12-17T14:15:00Z","2026-12-17T14:45:00Z","2026-12-17T15:25:00Z","2026-12-17T16:25:00Z"])assert.equal((await calibrationTick({env:token,now:new Date(t),client:client([],[])})).decision,"outside_calibration_slot");
});
