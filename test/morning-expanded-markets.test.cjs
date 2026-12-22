"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const m=require("../src/morning-prop-market-history.cjs");
const ice=require("../scripts/morning-court-ice-role-shadow.cjs");
const goalies=require("../scripts/morning-goalie-saves-shadow.cjs");
const {build}=require("../scripts/build-current-prop-identity-context.cjs");
const {ROOT}=require("../scripts/build-current-prop-nfl-rush-context.cjs");
const {makeRoleShadow}=require("../scripts/morning-nfl-role-shadow.cjs");
const {classify}=require("../src/operator-prop-research-scope.cjs");
const at="2026-11-29T17:23:43.921Z",tip="2026-11-29T18:00:00Z",h="a".repeat(64);
test("expanded markets preserve same-game totals and participation rules",()=>{
 a.deepEqual(Object.fromEntries(Object.entries(m.categories).map(([s,x])=>[s,x.size])),{NFL:17,NBA:11,NHL:8});
 a.deepEqual([...m.categories.NHL].sort(),["assists","blockedShots","goals","hits","points","powerPlayPoints","saves","sog"]);
 a.equal(m.values("NHL",{stats:{points:1,assists:1,powerPlayPoints:1}}).powerPlayPoints,undefined);
 a.equal(m.values("NBA",{points:20,rebounds:7,assists:3,pointsReboundsAssists:99}).pra,30);
 a.equal(m.values("NBA",{points:20,rebounds:7}).pra,undefined);
 a.equal(m.values("NFL",{stats:{attempts:0,carries:0,targets:0,rushing_yards:0}}).rushing_yards,undefined);
 a.equal(m.values("NFL",{stats:{carries:10,rushing_yards:0,targets:0}}).rushing_yards,0);
 a.equal(m.values("NFL",{stats:{fg_made:2,fg_att:3,pat_made:1,pat_att:1}}).kicking_points,7);
 a.equal(m.values("NHL",{stats:{saves:12,blockedShots:3}}).saves,undefined);
 a.equal(classify({sport:"NBA",platform:"PrizePicks",market:m.operatorLabel("NBA","Pts+Rebs+Asts"),period:"Full game"}).market,"pra");
 a.equal(classify({sport:"NHL",platform:"PrizePicks",market:"Blocked Shots",period:"1P"}).segment,"period_1");
 a.ok(m.scaleMass([{value:1}],1.5,1.2).higher>m.scaleMass([{value:1}],1.5,1).higher);
});
test("NBA role packets reject inconsistent combined stats and accept legitimate same-game PRA",()=>{
 const rows=["PG","SG","SF","PF","C"].map((position,i)=>({eventId:"0022600042",playerId:String(i+10),team:"LAL",opponent:"SAS",
 position,startAt:"2026-11-22T00:00:00Z",minutes:32,stats:{points:20,rebounds:6,assists:4,pra:30}}));
 const d={kind:"independent_court_ice_position_packet_v2",sport:"NBA",observedAt:at,sourceDigests:[h],rows};
 a.equal(ice.validate(d).rows.length,5);
 a.throws(()=>ice.validate({...d,rows:[{...rows[0],stats:{...rows[0].stats,pra:31}},...rows.slice(1)]}),/same_game/);
});
test("archived NFL position challenger uses separately scoped receptions, targets, carries and TDs",()=>{
 const f=makeRoleShadow(ROOT,at,build(ROOT,at).events);
 const o={sport:"NFL",period:"full_game",playerId:"00-0038597",eventId:"2026_12_NO_CIN",team:"CIN",opponent:"NO",startAt:tip,line:3.5};
 a.equal(f({...o,market:"receptions"})?.allowanceDenominator,"targets");
 a.equal(f({...o,market:"receiving_touchdowns",line:.5})?.allowanceDenominator,"targets");
 a.equal(f({...o,market:"rushing_touchdowns",line:.5})?.allowanceDenominator,"carries");
 a.equal(f({...o,market:"rushing_attempts"})?.opportunityField,"carries");
 a.equal(f({...o,market:"fg_made"}),null);
});
test("goalie saves needs a confirmed source-timed starter, true prior starts and opponent shots",()=>{
 const o={sport:"NHL",market:"saves",period:"full_game",eventId:"2026020099",playerId:"1234",team:"BUF",opponent:"NYR",startAt:tip,line:25.5};
 const starts=[{...o,official:true,status:"confirmed",sourceSha256:h,sourceUrl:"https://www.nhl.com/sabres/news/starting-goalie",observedAt:"2026-11-29T17:00:00Z"}];
 const events=[{sport:"NHL",eventId:o.eventId,startAt:tip,observedAt:starts[0].observedAt,
  teams:[{code:"BUF"},{code:"NYR"}],roster:[{playerId:o.playerId,team:"BUF",position:"G"}]}];
 const old=Array.from({length:8},(_,i)=>({eventId:"202602000"+(i+1),startAt:new Date(Date.UTC(2026,10,i+4,17)).toISOString(),
  availableAt:new Date(Date.UTC(2026,10,i+4,23)).toISOString(),official:true,sourceSha256:h}));
 const d={kind:"restricted_nhl_goalie_paper_evidence_v1",readbackAt:at,starts,
  finals:old.map(x=>({...x,playerId:o.playerId,team:"BUF",opponent:"CAR",started:true,saves:27,shotsAgainst:29})),
  teamShots:old.map(x=>({...x,team:"NYR",opponent:"PIT",shotsOnGoal:31}))};
 a.equal(goalies.prepare(d,at,events).prediction(o).confirmedStarter,true);
 a.equal(goalies.prepare({...d,starts:[{...starts[0],status:"projected"}]},at,events).prediction(o),null);
 a.equal(goalies.prepare({...d,finals:[{...d.finals[0],started:false},...d.finals.slice(1)]},at,events).prediction(o),null);
 a.equal(goalies.prepare({...d,starts:[...starts,{...starts[0],playerId:"5678"}]},at,events).prediction(o),null);
 a.equal(goalies.prepare({...d,readbackAt:tip},at,events).prediction(o),null);
});
test("goalie saves holds are counted by reason without changing any forecast",()=>{
 const o={sport:"NHL",market:"saves",period:"full_game",eventId:"2026020099",playerId:"1234",team:"BUF",opponent:"NYR",startAt:tip,line:25.5};
 const starts=[{...o,official:true,status:"confirmed",sourceSha256:h,sourceUrl:"https://www.nhl.com/sabres/news/starting-goalie",observedAt:"2026-11-29T17:00:00Z"}];
 const events=[{sport:"NHL",eventId:o.eventId,startAt:tip,observedAt:starts[0].observedAt,
  teams:[{code:"BUF"},{code:"NYR"}],roster:[{playerId:o.playerId,team:"BUF",position:"G"}]}];
 const old=Array.from({length:8},(_,i)=>({eventId:"202602000"+(i+1),startAt:new Date(Date.UTC(2026,10,i+4,17)).toISOString(),
  availableAt:new Date(Date.UTC(2026,10,i+4,23)).toISOString(),official:true,sourceSha256:h}));
 const d={kind:"restricted_nhl_goalie_paper_evidence_v1",readbackAt:at,starts,
  finals:old.map(x=>({...x,playerId:o.playerId,team:"BUF",opponent:"CAR",started:true,saves:27,shotsAgainst:29})),
  teamShots:old.map(x=>({...x,team:"NYR",opponent:"PIT",shotsOnGoal:31}))};
 const none=goalies.prepare(null,at,events);
 a.equal(none.prediction(o),null);a.equal(none.prediction({...o,market:"sog"}),null);
 a.deepEqual(none.holds,{no_goalie_evidence_as_of_board:1});
 a.deepEqual(goalies.prepare({...d,readbackAt:tip},at,events).prediction(o),null);
 const g=goalies.prepare(d,at,events);
 a.equal(g.prediction(o).confirmedStarter,true);
 a.equal(g.prediction({...o,playerId:"999"}),null);
 const p=goalies.prepare({...d,starts:[{...starts[0],status:"projected"}]},at,events);p.prediction(o);
 const f=goalies.prepare({...d,finals:d.finals.slice(1)},at,events);f.prediction(o);
 const s=goalies.prepare({...d,teamShots:d.teamShots.slice(4)},at,events);s.prediction(o);
 a.deepEqual(g.holds,{goalie_not_on_verified_roster:1});
 a.deepEqual(p.holds,{official_starter_not_confirmed:1});
 a.deepEqual(f.holds,{insufficient_goalie_starts:1});
 a.deepEqual(s.holds,{insufficient_opponent_games:1});
});
