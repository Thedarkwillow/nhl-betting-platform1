"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {readFileSync}=require("node:fs"),{resolve}=require("node:path");
const {execute,eligible}=require("../scripts/nov29-live-morning-research.cjs");
const at="2026-11-29T14:08:00Z", env={GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"schedule",
 GITHUB_RUN_ATTEMPT:"1",GITHUB_EVENT_SCHEDULE:"3 14 29 11 *"};
test("not early, late, duplicate rerun, or a delayed 6 AM dispatch at 9",()=>{
 a.equal(eligible(env,at),"06");
 for(const v of ["2026-11-29T13:58:00Z","2026-11-29T17:08:00Z","2027-11-29T14:08:00Z"])a.equal(eligible(env,v),null);
 a.equal(eligible({...env,GITHUB_RUN_ATTEMPT:"2"},at),null);
});
test("every configured trigger maps to its original Pacific hour only",()=>{
 const workflow=readFileSync(resolve(__dirname,"../.github/workflows/nov29-live-morning-research.yml"),"utf8");
 const crons=[...workflow.matchAll(/^    - cron: '([^']+)'$/gm)].map(m=>m[1]);
 a.deepEqual(crons,["3 14 29 11 *","17 14 29 11 *","3 17 29 11 *","17 17 29 11 *","37 17 29 11 *"]);
 for(const cron of [...crons,"3,17 14 29 11 *","3,17 17 29 11 *"]){
  const isMorning=cron.split(" ")[1]==="14";
  const trigger={...env,GITHUB_EVENT_SCHEDULE:cron};
  a.equal(eligible(trigger,"2026-11-29T14:44:00Z"),isMorning?"06":null);
  a.equal(eligible(trigger,"2026-11-29T17:44:00Z"),isMorning?null:"09");
  a.equal(eligible(trigger,"2026-11-29T18:00:00Z"),null);
  a.equal(eligible(trigger,"2027-11-29T17:44:00Z"),null);
  a.equal(eligible({...trigger,GITHUB_REF:"refs/heads/research"},at),null);
 }
 a.equal(eligible({...env,GITHUB_EVENT_SCHEDULE:"1 14 29 11 *"},at),null);
});
test("restricted claim reliably prevents spending twice and does not publicize offers",async()=>{
 let calls=0,partnerCalls=0;const m=new Map(),archive={putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;},read:async k=>m.get(k)};
 const options={clock:()=>at,make:()=>archive,partner:async()=>{partnerCalls++;return {rows:[["synthetic-original"]],receivedAt:at};},
  odds:async(_key,{archiveSample,canRequest})=>{a.ok(canRequest());calls++;
   return {creditsCharged:6,scopes:[await archiveSample({sport:"NBA",scope:{books:[{freshTimestampRows:1,exactLineRows:1}]},response:{rows:["synthetic-research"]}})]};}};
 const r=await execute(env,options);
 a.ok(r.partner.every(p=>p.status==="verified_r2_readback"));
 a.equal(r.oddsBackup.scopes[0].status,"verified_r2_readback");
 a.doesNotMatch(JSON.stringify(r),/synthetic-original|synthetic-research/);
 a.equal(r.trigger,"schedule");
 a.equal(r.scheduledCron,env.GITHUB_EVENT_SCHEDULE);
 const duplicates=await Promise.all([
  execute({...env,GITHUB_EVENT_SCHEDULE:"17 14 29 11 *"},options),
  execute({...env,GITHUB_EVENT_NAME:"workflow_dispatch",MORNING_RESEARCH_SLOT:"06"},options),
 ]);
 a.deepEqual(duplicates.map(x=>x.status),["slot_already_claimed","slot_already_claimed"]);
 a.equal(calls,1);
 a.equal(partnerCalls,2);
});
