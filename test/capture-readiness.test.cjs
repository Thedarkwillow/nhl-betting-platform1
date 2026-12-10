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
