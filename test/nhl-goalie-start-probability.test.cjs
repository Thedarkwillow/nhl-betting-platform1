"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const G=require("../src/nhl-goalie-start-probability.cjs");
test("previous starter repeat rate depends on back-to-back; mass split over recent starters; no future data",()=>{
 const rows=[];let id=1;const day=d=>"2026-11-"+String(d).padStart(2,"0");
 // Team A: goalie 1 starts rested games, goalie 2 starts the second half of back-to-backs.
 for(const d of [1,3,4,6,8,9,11,13,14,16,18,19]){const b2b=[4,9,14,19].includes(d);rows.push({gameId:id++,teamAbbrev:"AAA",playerId:b2b?2:1,goalieFullName:b2b?"Two":"One",gamesStarted:1,gameDate:day(d)});}
 rows.push({gameId:999,teamAbbrev:"AAA",playerId:2,gamesStarted:0,gameDate:day(19)});
 const s=G.starts(rows);a.equal(s.length,12);
 const rest=G.predict(s,"AAA","2026-11-21T23:00:00Z"),b2b=G.predict(s,"AAA","2026-11-20T23:00:00Z");
 a.equal(rest.context,"rest");a.equal(b2b.context,"b2b");
 a.ok(Math.abs(rest.goalies.reduce((x,g)=>x+g.p,0)-1)<1e-9);
 // Back-to-back second games were always the other goalie, so the previous starter (2, on the 19th) is unlikely to repeat.
 a.ok(b2b.goalies.find(g=>g.playerId==="2").p<0.3);
 a.equal(G.predict(s,"AAA","2026-11-01T23:00:00Z"),null);
 a.ok(G.backtest(s,{warmup:4}).games>0);
});
