"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const w=require("../scripts/finals-ingestion-watchdog.cjs");
const nfl=w.TARGETS[0];
test("slot instants respect Pacific time",()=>{a.equal(w.pacificInstant("2026-12-06","16:42").toISOString(),"2026-12-07T00:42:00.000Z");
 a.equal(w.pacificInstant("2026-07-06","16:42").toISOString(),"2026-07-06T23:42:00.000Z");});
test("dispatches once for a missed slot and never duplicates",()=>{
 const now=new Date("2026-12-07T01:10:00Z");
 a.equal(w.decide(nfl,[{head_branch:"main",event:"push",status:"completed",created_at:"2026-12-06T23:07:30Z"}],now).action,"dispatch");
 a.equal(w.decide(nfl,[{head_branch:"main",event:"workflow_dispatch",status:"completed",created_at:"2026-12-07T01:05:00Z"}],now).reason,"slot_already_served");
 a.equal(w.decide(nfl,[{head_branch:"main",event:"schedule",status:"queued",created_at:"2026-12-07T01:00:00Z"}],now).reason,"run_in_progress");
});
test("within grace, an older slot is not re-dispatched beyond 6 hours, and morning windows are protected",()=>{
 a.equal(w.decide(nfl,[],new Date("2026-12-07T00:55:00Z")).reason,"slot_older_than_6h");
 a.equal(w.decide(nfl,[],new Date("2026-12-07T14:30:00Z")).reason,"protected_morning_window");
});
test("run dispatches through the API with the job token only",async()=>{
 const calls=[];const client=async(u,o={})=>{calls.push([o.method??"GET",u]);return u.endsWith("/dispatches")?{status:204,ok:true}:{ok:true,json:async()=>({workflow_runs:[]})};};
 const r=await w.run({token:"t",client,now:()=>new Date("2026-12-07T01:10:00Z")});
 a.equal(r.results[0].action,"dispatch");a.equal(r.results[0].dispatched,true);a.equal(r.results.at(-2).reason,"no_recent_ingestion");a.equal(r.results.at(-1).reason,"no_recent_ingestion");a.equal(r.results.find(x=>x.file==="partner-esports-collection.yml").action,"dispatch");
 a.ok(calls.some(([m,u])=>m==="POST"&&u.includes("public-nfl-native-history.yml/dispatches")));
});
test("grading is woken once after an ingestion that no grading run followed",()=>{
 const now=new Date("2026-12-07T01:40:00Z"),ing=[{head_branch:"main",conclusion:"success",updated_at:"2026-12-07T01:20:00Z"}];
 a.equal(w.gradeDecision(ing,[{head_branch:"main",event:"push",created_at:"2026-12-07T01:22:00Z"}],now).action,"dispatch");
 a.equal(w.gradeDecision(ing,[{head_branch:"main",event:"workflow_dispatch",created_at:"2026-12-07T01:25:00Z"}],now).reason,"grading_already_followed");
 a.equal(w.gradeDecision([],[],now).reason,"no_recent_ingestion");
 a.equal(w.gradeDecision(ing,[],new Date("2026-12-07T14:30:00Z")).reason,"protected_morning_window");
});
test("interval targets dispatch after the interval and never while a run is active",()=>{
 const t={file:"partner-esports-collection.yml",everyMinutes:180},now=new Date("2026-12-07T04:10:00Z");
 a.equal(w.decideInterval(t,[{head_branch:"main",event:"workflow_dispatch",status:"completed",created_at:"2026-12-07T00:49:00Z"}],now).action,"dispatch");
 a.equal(w.decideInterval(t,[{head_branch:"main",event:"workflow_dispatch",status:"completed",created_at:"2026-12-07T03:40:00Z"}],now).reason,"within_interval");
 a.equal(w.decideInterval(t,[{head_branch:"main",event:"schedule",status:"queued",created_at:"2026-12-07T00:00:00Z"}],now).reason,"run_in_progress");
 a.equal(w.decideInterval(t,[],new Date("2026-12-07T17:30:00Z")).reason,"protected_morning_window");
});


test("a main ingestion started before the due slot still blocks another dispatch while active",()=>{
 const now=new Date("2026-12-07T01:10:00Z");
 for(const status of ["queued","in_progress","waiting","pending","requested"]){
  const run={head_branch:"main",event:"schedule",status,created_at:"2026-12-06T23:50:00Z"};
  a.equal(w.decide(nfl,[run],now).reason,"run_in_progress");
  a.equal(w.decide(nfl,[{...run,head_branch:"dev",event:"pull_request"}],now).action,"dispatch");
 }
});
test("an active earlier grade or publication defers follow-up until that run finishes",()=>{
 const now=new Date("2026-12-07T01:40:00Z"),ing=[{head_branch:"main",conclusion:"success",updated_at:"2026-12-07T01:20:00Z"}];
 for(const status of ["queued","in_progress","waiting","pending","requested"]){
  const run={head_branch:"main",event:"workflow_dispatch",status,created_at:"2026-12-07T01:10:00Z"};
  a.equal(w.gradeDecision(ing,[run],now).reason,"run_in_progress");
  a.equal(w.gradeDecision(ing,[{...run,status:"completed"}],now).action,"dispatch");
  a.equal(w.gradeDecision(ing,[{...run,event:"pull_request",head_branch:"branch"}],now).action,"dispatch");
 }
});
test("all watchdog paths retain inclusive protected endpoint minutes",()=>{
 for(const instant of ["2026-12-07T15:40:59Z","2026-12-07T18:40:59Z","2026-07-07T14:40:59Z","2026-07-07T17:40:59Z"]){
  const now=new Date(instant),target=w.INTERVAL_TARGETS[0];
  a.equal(w.decide(nfl,[],now).reason,"protected_morning_window");
  a.equal(w.decideInterval(target,[],now).reason,"protected_morning_window");
  a.equal(w.gradeDecision([],[],now).reason,"protected_morning_window");
 }
 for(const instant of ["2026-12-07T15:41:00Z","2026-12-07T18:41:00Z","2026-07-07T14:41:00Z","2026-07-07T17:41:00Z"]){
  const now=new Date(instant);
  a.notEqual(w.decideInterval(w.INTERVAL_TARGETS[0],[],now).reason,"protected_morning_window");
 }
});
test("active earlier ingestion and grading jobs cause no duplicate API POST",async()=>{
 const calls=[],now=new Date("2026-12-07T01:40:00Z"),active={head_branch:"main",event:"schedule",status:"in_progress",created_at:"2026-12-06T23:50:00Z"},done={head_branch:"main",event:"schedule",status:"completed",conclusion:"success",created_at:"2026-12-07T00:45:00Z",updated_at:"2026-12-07T01:20:00Z"};
 const client=async(u,o={})=>{
  calls.push([o.method??"GET",u]);
  if(u.endsWith("/dispatches"))return {status:204,ok:true};
  return {ok:true,json:async()=>({workflow_runs:u.includes("status=success")?[done]:[active]})};
 };
 const r=await w.run({token:"fixture",client,now:()=>now});
 a.equal(calls.filter(([m])=>m==="POST").length,0);
 a.ok(r.results.every(x=>x.reason==="run_in_progress"));
});
