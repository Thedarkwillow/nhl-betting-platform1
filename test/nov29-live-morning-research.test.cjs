"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {execute,eligible}=require("../scripts/nov29-live-morning-research.cjs");
const at="2026-11-29T14:08:00Z", env={GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"schedule",
 GITHUB_RUN_ATTEMPT:"1",GITHUB_EVENT_SCHEDULE:"3,17 14 29 11 *"};
test("not early, late, duplicate rerun, or a delayed 6 AM dispatch at 9",()=>{
 a.equal(eligible(env,at),"06");
 for(const v of ["2026-11-29T13:58:00Z","2026-11-29T17:08:00Z","2027-11-29T14:08:00Z"])a.equal(eligible(env,v),null);
 a.equal(eligible({...env,GITHUB_RUN_ATTEMPT:"2"},at),null);
});
test("restricted claim reliably prevents spending twice and does not publicize offers",async()=>{
 let calls=0;const m=new Map(),archive={putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;},read:async k=>m.get(k)};
 const options={clock:()=>at,make:()=>archive,partner:async()=>({rows:[["synthetic-original"]],receivedAt:at}),
  odds:async(_key,{archiveSample,canRequest})=>{a.ok(canRequest());calls++;
   return {creditsCharged:6,scopes:[await archiveSample({sport:"NBA",scope:{books:[{freshTimestampRows:1,exactLineRows:1}]},response:{rows:["synthetic-research"]}})]};}};
 const r=await execute(env,options);
 a.ok(r.partner.every(p=>p.status==="verified_r2_readback"));
 a.equal(r.oddsBackup.scopes[0].status,"verified_r2_readback");
 a.doesNotMatch(JSON.stringify(r),/synthetic-original|synthetic-research/);
 a.equal((await execute(env,options)).status,"slot_already_claimed");
 a.equal(calls,1);
});
