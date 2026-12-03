"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{run}=require("../scripts/manual-multisport-archive-capture.cjs");
const {manualScopes}=require("../scripts/multisport-board-model-intake.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const at="2026-12-03T22:00:00Z",env={GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_RUN_ATTEMPT:"1",GITHUB_RUN_ID:"123",MANUAL_CAPTURE_APPROVED:"true",MANUAL_CAPTURE_SPORT:"NHL",MANUAL_CAPTURE_PLATFORM:"PrizePicks"};
function store(){const m=new Map();return {putIfAbsent:async(k,v)=>{if(m.has(k))return false;m.set(k,v);return true;},read:async(k,{missingOk=false}={})=>{if(m.has(k))return m.get(k);if(missingOk)return null;throw Error("missing");}};}
test("actual-time manual outside morning slot creates consumable exact receipt without additional model requests",async()=>{
 const vault=store(),rows=[COLUMNS.map(k=>k==="projectionId"?"p":null)];
 const result=await run(env,{clock:()=>at,make:()=>vault,pull:async()=>({receivedAt:at,rows})});
 a.equal(result.status,"manual_recovery_evaluated");
 const inputs=await manualScopes(vault,"2026-12-03",at,"v1","123");
 a.equal(inputs.length,1);a.equal(inputs[0].lane,"manual");a.equal(inputs[0].d.rows.length,1);
 const again=await run(env,{clock:()=>at,make:()=>vault,pull:async()=>{throw Error("must not pull twice");}});a.equal(again.status,"already_claimed");
});
test("unapproved or non-main manual cannot access archive or provider",async()=>{
 const x=await run({...env,MANUAL_CAPTURE_APPROVED:"false"},{clock:()=>at,make:()=>{throw Error("access");}});a.equal(x.status,"not_authorized");
});
