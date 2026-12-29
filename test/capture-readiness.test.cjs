"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const R=require("../scripts/capture-readiness.cjs");
const ev=(sport,codes,startAt,roster=[])=>({sport,source:"Independent event roster test",eventId:"e"+codes.join(""),startAt,observedAt:"2026-12-09T12:20:00Z",teams:codes.map(code=>({code})),roster});
test("schedule coverage finds games with no identity event (the Dec 9 NBA failure)",()=>{
 const games=[{startAt:"2026-12-11T00:00:00Z",teams:["BOS","NYK"]},{startAt:"2026-12-11T00:30:00Z",teams:["LAL","GSW"]}];
 const c=R.scheduleCoverage(games,[ev("NBA",["NYK","BOS"],"2026-12-11T00:05:00Z")]);
 a.equal(c.scheduled,2);a.equal(c.withIdentity,1);a.equal(c.missing,1);
 a.deepEqual(R.verdict("NBA",c,null),["scheduled_games_without_identity"]);
 a.deepEqual(R.verdict("NBA",R.scheduleCoverage(games.slice(0,1),[ev("NBA",["BOS","NYK"],"2026-12-11T00:00:00Z")]),null),[]);
});
test("board replay reports the match rate the next capture would get",()=>{
 const roster=[{playerId:"8470001",name:"Test Winger",team:"LAK",position:"C",jersey:"12",matchRoster:true}];
 const doc={rows:Array.from({length:25},(_,i)=>({identity:{sport:"NHL",player:"Test Winger",team:i<20?"LA":"XYZ",opponent:"BOS",startAt:"2026-12-10T03:00:00Z",position:"C",jersey:"12"}}))};
 const b=R.boardReplay("NHL",doc,[ev("NHL",["LAK","BOS"],"2026-12-10T03:00:00Z",roster)],"2026-12-09T13:25:00Z");
 a.equal(b.upcomingRows,25);a.equal(b.matched,20);a.equal(b.unresolvedTeamCodes,1);
 a.deepEqual(R.verdict("NHL",null,b),["unresolved_team_codes"]);
 const low={upcomingRows:100,matchRate:0.3,unresolvedTeamCodes:0};a.deepEqual(R.verdict("NHL",null,low),["board_replay_match_rate_low"]);
});

test("board replay ignores rows beyond the checked window (next-next-day games)",()=>{
 const doc={rows:[{identity:{sport:"NBA",player:"X",team:"BOS",opponent:"NYK",startAt:"2026-12-11T20:00:00Z"}}]};
 a.equal(R.boardReplay("NBA",doc,[],"2026-12-09T13:25:00Z").upcomingRows,0);
});

test("a code the capture matcher resolves (NBA LA -> LAC) is not flagged",()=>{
 const doc={rows:[{identity:{sport:"NBA",player:"X",team:"LA",opponent:"BOS",startAt:"2026-12-10T03:00:00Z"}}]};
 a.equal(R.boardReplay("NBA",doc,[ev("NBA",["LAC","BOS"],"2026-12-10T03:00:00Z")],"2026-12-09T13:25:00Z").unresolvedTeamCodes,0);
});

test("schedule diagnostic separates missing team pair from exact pair clock mismatch and unusable clock",()=>{
 const now="2026-12-27T13:25:00Z",g=(teams,startAt="2026-12-29T01:25:00Z")=>({teams,startAt});
 const games=[g(["BOS","NYR"]),g(["LAK","ANA"]),g(["PHI","PIT"]),g(["TOR","MTL"])];
 const events=[ev("NHL",["NYR","BOS"],"2026-12-29T01:40:00Z"),ev("NHL",["LA","ANA"],"2026-12-29T01:40:01Z"),ev("NHL",["PHI","PIT"],"invalid")];
 const c=R.scheduleCoverage(games,events,now);
 a.equal(c.scheduled,4);a.equal(c.withIdentity,1);a.equal(c.missing,3);
 a.deepEqual(c.missingHoursAhead,[36,36,36]);
 a.deepEqual(c.missingReasons,{same_pair_clock_mismatch:1,same_pair_clock_unverified:1,no_canonical_team_pair:1});
 a.deepEqual(R.verdict("NHL",c,null),["scheduled_games_without_identity"]);
 a.ok(!JSON.stringify(c).includes("LAK"));
});
test("partial and unavailable scoreboards cannot certify readiness and never trigger identity refresh on their own",async()=>{
 const {mock}=require("node:test"),I=require("../scripts/current-independent-identity.cjs");
 const identity=mock.method(I,"asOfIdentity",async()=>({events:[]}));
 const refresh=mock.method(I,"refresh",async()=>{throw Error("unexpected_refresh");});
 try{
  let calls=0;
  const r=await R.run({read:async()=>null},{now:()=>"2026-12-27T13:25:00Z",client:async url=>{
   calls++;
   if(url.includes("hockey"))return {status:200,text:async()=>JSON.stringify({})};
   if(url.includes("basketball")&&url.endsWith("20261228"))return {status:503};
   return {status:200,text:async()=>JSON.stringify({events:[]})};
  }});
  a.equal(calls,14);a.equal(refresh.mock.callCount(),0);a.equal(r.ready,false);a.equal(r.repair,null);
  a.deepEqual(r.final.NHL.notReady,["scoreboard_unavailable"]);
  a.deepEqual(r.final.NBA.notReady,["scoreboard_partial"]);
  a.deepEqual(r.final.NFL.notReady,[]);
  a.equal(r.final.NBA.schedule.sourceDaysVerified,2);
  a.equal(r.final.NHL.schedule.sourceDaysVerified,0);
  a.equal(r.final.NFL.schedule.sourceDaysVerified,8);
 }finally{identity.mock.restore();refresh.mock.restore();}
});
test("a verified empty schedule remains ready rather than being counted as a source failure",async()=>{
 const {mock}=require("node:test"),I=require("../scripts/current-independent-identity.cjs");
 const identity=mock.method(I,"asOfIdentity",async()=>({events:[]}));
 try{
  const r=await R.run({read:async()=>null},{checkOnly:true,now:()=>"2026-12-27T13:25:00Z",client:async()=>({status:200,text:async()=>JSON.stringify({events:[]})})});
  a.equal(r.ready,true);a.equal(r.final.NHL.schedule.scheduled,0);a.equal(r.final.NHL.schedule.sourceDaysVerified,3);
 }finally{identity.mock.restore();}
});

test("repair diagnostics distinguish failed readiness sport from all-sports discovery and retain known counts only",async()=>{
 const {mock}=require("node:test"),I=require("../scripts/current-independent-identity.cjs"),at=new Date().toISOString();
 const identity=mock.method(I,"asOfIdentity",async()=>({events:[]}));
 const refresh=mock.method(I,"refresh",async()=>({status:"current_identity_readback_verified",requests:1,byStage:{nhl_schedule_matches:2,nhl_archived_schedule_matches:1,nfl_espn_schedule_matches:3,unexpected:"not a numeric count"},events:[ev("NBA",["BOS","NYK"],at),ev("NHL",["BOS","NYR"],at)]}));
 try{
  const game={date:new Date(Date.parse(at)+4*3600000).toISOString(),competitions:[{status:{type:{state:"pre"}},competitors:[{team:{abbreviation:"BOS"}},{team:{abbreviation:"NYR"}}]}]};
  const r=await R.run({read:async()=>null},{now:()=>at,client:async url=>({status:200,text:async()=>JSON.stringify({events:url.includes("hockey")?[game]:[]})})});
  a.equal(refresh.mock.callCount(),1);
  a.deepEqual(r.repair.sports,["NHL"]);a.equal(r.repair.discoveryScope,"all_sports");
  a.deepEqual(r.repair.discoveryStageCounts,{nhl_schedule_matches:2,nhl_archived_schedule_matches:1,nfl_espn_schedule_matches:3});
  a.deepEqual(r.repair.readbackEvents,{NBA:1,NHL:1,NFL:0});
  a.equal(r.ready,false);a.equal(r.requests,29);
 }finally{identity.mock.restore();refresh.mock.restore();}
});
