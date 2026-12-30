"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {attachSnaps,LAG_DAYS}=require("../scripts/evaluate-nfl-participation-challengers.cjs");
const m=require("../src/model-challenger-evaluation.cjs");
test("snaps attach with a 7-day availability lag and feed the experimental challenger only",()=>{
 const finals=[],agg={kind:"nfl_participation_snap_aggregate_v1",games:{}};
 for(let g=0;g<10;g++){const startAt=new Date(Date.parse("2025-09-07T17:00:00Z")+g*7*864e5).toISOString(),id="2025_"+String(g+1).padStart(2,"0")+"_A_B";
  finals.push({sport:"NFL",market:"receptions",playerId:"00-0000001",eventId:id,startAt,availableAt:new Date(Date.parse(startAt)+864e5).toISOString(),officialFinal:true,value:4+g%3,team:"KC",opponent:"BUF"});
  agg.games[id]={uploadedAt:"2025-09-01T00:00:00Z",teams:{KC:65},players:{"00-0000001":{team:"KC",snaps:50}}};}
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
 const tracked=execSync("git ls-files",{encoding:"utf8",maxBuffer:256*1024*1024}).split("\n").filter(f=>/pbp_participation|participation.*\.csv|snap-aggregate/i.test(f));
 a.deepEqual(tracked,[]);
});
test("availability is the later of the verified upload clock and kickoff plus 7 days",()=>{
 const f=[{sport:"NFL",playerId:"p",eventId:"2025_05_A_B",startAt:"2025-10-05T17:00:00Z"},{sport:"NFL",playerId:"p",eventId:"2025_06_A_B",startAt:"2025-10-12T17:00:00Z"},{sport:"NFL",playerId:"p",eventId:"2025_07_A_B",startAt:"2025-10-19T17:00:00Z"}];
 const agg={games:{"2025_05_A_B":{uploadedAt:"2026-02-15T00:00:00Z",teams:{KC:60},players:{p:{team:"KC",snaps:40}}},"2025_06_A_B":{uploadedAt:"2025-10-01T00:00:00Z",teams:{KC:60},players:{p:{team:"KC",snaps:40}}},
  "2025_07_A_B":{teams:{KC:60},players:{p:{team:"KC",snaps:40}}}}};
 a.equal(attachSnaps(f,agg),2);a.equal(f[0].snaps.availableAt,"2026-02-15T00:00:00.000Z");a.equal(f[1].snaps.availableAt,"2025-10-19T17:00:00.000Z");a.equal(f[2].snaps,undefined);
 a.equal(f[0].snaps.season,2025);
});
test("only NFL rows are kept, but every sport's freeze clock still selects history snapshots",async()=>{
 const {nflGrades}=require("../scripts/evaluate-nfl-participation-challengers.cjs");
 const rows=[{sport:"NBA",asOf:"2026-12-10T14:00:00Z",line:1},{sport:"NFL",asOf:"2026-12-10T17:00:00Z",line:2},null];
 const got=await nflGrades({},"2026-12-11T00:00:00.000Z",async(_,t,days)=>{a.equal(t,Date.parse("2026-12-11T00:00:00Z"));a.equal(days,45);return {grades:rows,docs:3};});
 a.equal(got.docs,3);a.deepEqual(got.grades,[rows[1]]);
 a.deepEqual(got.clocks.map(c=>c.asOf),["2026-12-10T14:00:00Z","2026-12-10T17:00:00Z",undefined]);
});
test("the NFL-only history equals the NFL rows of the full history",()=>{
 const {nflHistory}=require("../scripts/evaluate-nfl-participation-challengers.cjs"),{history}=require("../scripts/morning-paper-research.cjs");
 const root=path.join(__dirname,".."),at="2026-12-01T12:00:00.000Z",got=nflHistory(root,at,{context:true});
 a.ok(got.length>0);a.deepEqual(got,history(root,at,{context:true}).filter(v=>v.sport==="NFL"));
});
