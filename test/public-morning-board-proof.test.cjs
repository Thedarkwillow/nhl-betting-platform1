"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {sameSlot,check,persist}=require("../src/public-morning-board-proof.cjs");
const date="2026-11-29", slot="06", readAt=date+"T14:07:00Z", observed=date+"T14:06:30Z";
const r={id:"provider-1",source_projection_id:"native-1",source:"prizepicks",league:"NBA",status:"active",is_demo:false,
 player:{id:"player-1",name:"synthetic"},event:{id:"event-1",starts_at:date+"T22:00:00Z"},market:{stat:"Points",period:"full_game"},observed_at:observed,line:12.5,
 selections:[{side:"more",available:true,tier:"goblin"},{side:"less",available:false,tier:"standard"}]};
const page=(rows,next_cursor=null,requestCursor=null)=>({readAt,requestCursor,
 response:{meta:{mode:"live",source_status:"fresh",observed_at:observed,count:rows.length,next_cursor},data:rows}});
const input=(pages=[page([r])],expectedCount=1)=>({platform:"PrizePicks",league:"NBA",date,slot,pages,coverage:{count:expectedCount,observedAt:observed}});
test("source pages must be complete at one observation within the correct Pacific slot",()=>{
 a.equal(sameSlot(readAt,date,slot),true);
 a.equal(sameSlot(readAt,date,"09"),false);
 a.equal(check(input()).rows.length,1);
 a.throws(()=>check({...input(),coverage:{count:1,observedAt:readAt}}),/count_mismatch/);
 a.throws(()=>check(input([page([r],"after")],1)),/partial/);
 a.throws(()=>check(input([page([r],"after"),page([r],null,"after")],2)),/duplicate/);
 const p=page([r]);p.response.meta.plan_limit=1;
 a.throws(()=>check(input([p])),/unverified_page/);
});
test("requires original native ID and explicit side, period, and threshold",()=>{
 for(const invalid of [{...r,source_projection_id:null},{...r,market:{stat:"Points"}},{...r,line:"12.5"},{...r,selections:[{side:"more",available:true,tier:"unknown"}]}])
  a.throws(()=>check(input([page([invalid])])));
 const ud={...r,source:"underdog",line_id:"udl-1",selections:[{side:"higher",available:true,tier:"boosted"}]};
 a.equal(check({...input([page([ud])]),platform:"Underdog"}).rows[0].line_id,"udl-1");
});
test("fails closed on late or refreshed source pages",()=>{
 const late=page([r]);late.readAt=date+"T17:07:00Z";
 a.throws(()=>check(input([late])),/invalid_slot/);
 const newer=page([{...r,id:"provider-2",source_projection_id:"native-2"}],null,"after");
 newer.response.meta.observed_at=date+"T14:06:31Z";
 a.throws(()=>check(input([page([r],"after"),newer],2)),/refreshed/);
});
test("archive must be create-only, and receipt exists only after exact readback",async()=>{
 await a.rejects(persist(input()),/unconfigured/);
 const clock=()=>readAt;
 let bytes;
 const archive={putIfAbsent:async(_k,v)=>{if(bytes)return false;bytes=v;return true;},read:async()=>bytes};
 const receipt=await persist(input(),archive,{clock});
 a.equal(receipt.offers,1);a.equal(receipt.archiveReadbackVerified,true);
 a.doesNotMatch(JSON.stringify(receipt),/synthetic|native-1|player-1/);
 await a.rejects(persist(input(),archive,{clock}),/write_conflict/);
 await a.rejects(persist(input(),{putIfAbsent:async()=>true,read:async()=>Buffer.from("different")},{clock}),/readback_mismatch/);
});
