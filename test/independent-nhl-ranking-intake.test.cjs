"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {readScheduled,latest,main}=require("../scripts/independent-nhl-ranking-intake.cjs");
const {sha}=require("../scripts/morning-board-identity-join.cjs"),{COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const enc=x=>Buffer.from(JSON.stringify(x)+"\n"),date="2026-12-04",at="2026-12-04T14:10:00Z",obs="2026-12-04T14:03:05Z",base="morning/"+date+"/06/partner-prizepicks";
function fixture(){
 const runId="123",cron="3 6 * * *",mode="cron_matched",rows=Array.from({length:200},(_,i)=>COLUMNS.map(k=>k==="projectionId"?"p"+i:null));
 const d={kind:"original_partner_projection_snapshot_v1",sport:"NHL",observedAt:obs,source:"partner-api.prizepicks.com",columns:COLUMNS,rows,nativeAppEntitlementVerified:false,schedule:{cron,runId,triggerIdentification:mode}};
 const raw=enc(d),r={kind:"scheduled_direct_partner_scope_receipt_v1",date,slot:"06",sport:"NHL",cron,runId,observedAt:obs,readbackAt:"2026-12-04T14:03:10Z",count:200,sha256:sha(raw),triggerIdentification:mode};
 const m=new Map([[base+"/NHL-scheduled-receipt.json",enc(r)],[base+"/NHL.json",raw],[base+"/NHL-3-claim.json",enc({at:"2026-12-04T14:03:00Z",runId})]]);
 return {m,r,d,vault:{read:async(k,{missingOk=false}={})=>{if(m.has(k))return m.get(k);if(missingOk)return null;throw Error("missing");}}};
}
test("future genuine scheduled receipt uses exact immutable board, claim and scope",async()=>{
 const {vault}=fixture();const x=await latest(vault,at);
 a.equal(x.sourceLane,"scheduled_partner");a.equal(x.sourceSlot,"06");a.equal(x.d.rows.length,200);
 a.equal(await readScheduled(vault,date,"09",at),null);
});
test("reject wrong digest, missing claim and receipt outside slot",async()=>{
 for(const change of ["digest","claim","clock"]){
  const {m,r,vault}=fixture();
  if(change==="digest")m.set(base+"/NHL.json",enc({bad:true}));
  if(change==="claim")m.delete(base+"/NHL-3-claim.json");
  if(change==="clock")m.set(base+"/NHL-scheduled-receipt.json",enc({...r,readbackAt:"2026-12-04T15:03:00Z"}));
  await a.rejects(readScheduled(vault,date,"06",at));
 }
});
test("no board never invokes model and future board invokes internal model exactly once",async()=>{
 let calls=0;const model=async()=>{calls++;return {ok:true}};
 a.equal(await main({}, {clock:()=>at,select:async()=>null,model}),null);a.equal(calls,0);
 const x=await main({}, {clock:()=>at,select:async()=>({r:{},d:{}}),model});a.equal(x.ok,true);a.equal(calls,1);
});

test("external in-hour NHL receipt requires matching claim and raw provenance",async()=>{const {m,r,d,vault}=fixture();const mode="external_in_hour_dispatch",trigger="workflow_dispatch",attempt="3";const nd={...d,schedule:{...d.schedule,cron:null,triggerIdentification:mode,trigger,attempt}};const raw=enc(nd);const nr={...r,cron:null,triggerIdentification:mode,trigger,attempt,sha256:sha(raw)};m.set(base+"/NHL.json",raw);m.set(base+"/NHL-scheduled-receipt.json",enc(nr));m.set(base+"/NHL-3-claim.json",enc({at:"2026-12-04T14:03:00Z",runId:r.runId,trigger,triggerIdentification:mode,attempt}));a.equal((await readScheduled(vault,date,"06",at)).r.triggerIdentification,mode);m.set(base+"/NHL-3-claim.json",enc({at:"2026-12-04T14:03:00Z",runId:r.runId}));await a.rejects(readScheduled(vault,date,"06",at),/claim/);});
