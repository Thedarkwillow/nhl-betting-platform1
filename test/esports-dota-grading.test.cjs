"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {settle}=require("../scripts/esports-dota-forecasts.cjs");
const P=(id,k,lh=100)=>({accountId:id,kills:k,deaths:2,assists:5,lastHits:lh});
const M=(id,series,iso,players,league=7,teams=[1,2])=>({matchId:id,seriesId:series,leagueId:league,startTime:iso,radiantTeamId:teams[0],direTeamId:teams[1],players});
const row={offerId:"o",market:"kills",maps:[1,2],line:9.5,startAt:"2026-12-09T15:00:00Z",accountId:11,teamId:1,opponentTeamId:2};
const now=Date.parse("2026-12-10T12:00:00Z");
test("one series, map order by start, exact listed maps; kills and fantasy",()=>{
 const ms=[M(2,50,"2026-12-09T15:55:00Z",[P(11,4)]),M(1,50,"2026-12-09T15:05:00Z",[P(11,7)]),M(3,50,"2026-12-09T16:50:00Z",[P(11,9)])];
 const g=settle(row,ms,{now});a.equal(g.status,"graded");a.equal(g.actual,11);a.equal(g.outcome,"higher");a.deepEqual(g.matchIds,[1,2]);
 const f=settle({...row,market:"underdogFantasyPoints",line:60.5},ms,{now});a.equal(f.actual,(7*3+10-2+2)+(4*3+10-2+2));
});
test("ambiguity, missing participation, missing maps and incomplete stats are never guessed",()=>{
 const two=[M(1,50,"2026-12-09T15:05:00Z",[P(11,7)]),M(2,50,"2026-12-09T15:55:00Z",[P(11,4)]),M(5,60,"2026-12-09T17:00:00Z",[P(11,1)])];
 a.equal(settle(row,two,{now}).reason,"ambiguous_series");
 a.equal(settle(row,[M(1,50,"2026-12-09T15:05:00Z",[P(11,7)]),M(2,50,"2026-12-09T15:55:00Z",[P(12,4)])],{now}).reason,"player_not_on_every_listed_map");
 a.equal(settle(row,[M(1,50,"2026-12-09T15:05:00Z",[P(11,7)])],{now}).reason,"listed_map_not_played");
 a.equal(settle(row,[M(1,50,"2026-12-09T15:05:00Z",[P(11,7)])],{now:Date.parse("2026-12-09T16:00:00Z")}).reason,"series_in_progress");
 a.equal(settle({...row,market:"underdogFantasyPoints"},[M(1,50,"2026-12-09T15:05:00Z",[P(11,7,null)]),M(2,50,"2026-12-09T15:55:00Z",[P(11,4)])],{now}).reason,"incomplete_statistics");
 a.equal(settle(row,[M(1,null,"2026-12-09T15:05:00Z",[P(11,7)])],{now}).reason,"series_id_missing");
 a.equal(settle(row,[M(1,50,"2026-12-09T15:05:00Z",[P(11,7)],7),M(2,50,"2026-12-09T15:55:00Z",[P(11,4)],8)],{now}).reason,"mixed_league");
 a.equal(settle(row,[],{now:Date.parse("2026-12-11T00:00:00Z")}).reason,"no_series_found_after_24h");
});
