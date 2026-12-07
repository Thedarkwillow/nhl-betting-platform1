"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {attachSnaps,LAG_DAYS}=require("../scripts/evaluate-nfl-participation-challengers.cjs");
const m=require("../src/model-challenger-evaluation.cjs");
test("snaps attach with a 7-day availability lag and feed the experimental challenger only",()=>{
 const finals=[],agg={kind:"nfl_participation_snap_aggregate_v1",games:{}};
 for(let g=0;g<10;g++){const startAt=new Date(Date.parse("2025-09-07T17:00:00Z")+g*7*864e5).toISOString(),id="2025_"+String(g+1).padStart(2,"0")+"_A_B";
  finals.push({sport:"NFL",market:"receptions",playerId:"00-0000001",eventId:id,startAt,availableAt:new Date(Date.parse(startAt)+864e5).toISOString(),officialFinal:true,value:4+g%3,team:"KC",opponent:"BUF"});
  agg.games[id]={teams:{KC:65},players:{"00-0000001":{team:"KC",snaps:50}}};}
 a.equal(attachSnaps(finals,agg),10);a.equal(LAG_DAYS,7);
 a.equal(finals[0].snaps.availableAt,"2025-09-14T17:00:00.000Z");
 const idx=m.indexHistory(finals);
 const c=m.challengers({sport:"NFL",market:"receptions",playerId:"00-0000001",eventId:"next",team:"KC",opponent:"BUF",line:4.5,asOf:"2025-11-30T17:00:00Z",probability:{higher:.5,lower:.5}},idx);
 a.ok(c.snapGames>=5);a.ok(c.snapShareFTN>0&&c.snapShareFTN<1);
 const early=m.challengers({sport:"NFL",market:"receptions",playerId:"00-0000001",eventId:"next",team:"KC",line:4.5,asOf:"2025-10-10T17:00:00Z",probability:{higher:.5,lower:.5}},idx);
 a.equal(early.snapShareFTN,undefined);
});
test("the public evaluation contract rejects any FTN-derived result",()=>{
 const base={kind:m.KIND,generatedAt:"2026-12-07T00:00:00Z",paidRequests:0,modelApproved:false,promotionEligible:false,originalPlatformVerified:false,rows:{},holdout:{},coverage:{withSnapShareFTN:0}};
 a.doesNotThrow(()=>m.validatePublic(base,Date.parse("2026-12-08T00:00:00Z")));
 a.throws(()=>m.validatePublic({...base,coverage:{withSnapShareFTN:3}},Date.parse("2026-12-08T00:00:00Z")));
});
test("no participation data file is tracked in the repository",()=>{
 const {execSync}=require("node:child_process");
 const tracked=execSync("git ls-files",{encoding:"utf8"}).split("\n").filter(f=>/pbp_participation|participation.*\.csv|snap-aggregate/i.test(f));
 a.deepEqual(tracked,[]);
});
