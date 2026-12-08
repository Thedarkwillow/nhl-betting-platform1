"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {classify,canon}=require("../scripts/resolve-pending-participation.cjs");
const nba={players:[{playerId:"1"}],absences:[{team:"BOS",nameKey:canon("Al Horford"),reason:"DNP-REST"},{team:"BOS",nameKey:canon("Twin A"),reason:"x"},{team:"BOS",nameKey:canon("Twin A"),reason:"y"}],espnEventId:"401",responseSha256:"a".repeat(64)};
const skaters=(team,n)=>Array.from({length:n},(_,i)=>({playerId:9000+i+(team==="BOS"?0:100),team,group:i<12?"forwards":"defense"}));
const nhlFull={rows:[...skaters("BOS",18),{playerId:1,team:"BOS",group:"goalies"},...skaters("TOR",18),{playerId:2,team:"TOR",group:"goalies"}],sourceUrl:"u"};
const ev={nbaGame:id=>id==="g1"?nba:null,nhlGame:id=>id==="n1"?nhlFull:id==="n2"?{rows:skaters("BOS",13)}:null};
test("NBA: void only with official-box absence plus a unique did-not-play listing",()=>{
 a.deepEqual(classify({sport:"NBA",eventId:"g1",playerId:"77",identity:{player:"Al Horford",team:"BOS"}},ev).status,"void");
 a.equal(classify({sport:"NBA",eventId:"g1",playerId:"1",identity:{player:"X",team:"BOS"}},ev).reason,"nba_played_market_not_settled");
 a.equal(classify({sport:"NBA",eventId:"g1",playerId:"78",identity:{player:"Twin A",team:"BOS"}},ev).reason,"nba_absence_ambiguous");
 a.equal(classify({sport:"NBA",eventId:"g1",playerId:"79",identity:{player:"Nobody",team:"BOS"}},ev).reason,"nba_not_in_box_or_absence_list");
 a.equal(classify({sport:"NBA",eventId:"g9",playerId:"1"},ev).reason,"nba_reconciled_game_not_collected");
});
test("NHL: void only against a complete dressed list; NFL never voided without inactives",()=>{
 const v=classify({sport:"NHL",eventId:"n1",playerId:5555,identity:{team:"BOS"}},ev);a.equal(v.status,"void");a.equal(v.reason,"did_not_dress");
 a.equal(classify({sport:"NHL",eventId:"n1",playerId:9003,identity:{team:"BOS"}},ev).reason,"nhl_dressed_market_not_settled");
 a.equal(classify({sport:"NHL",eventId:"n2",playerId:5555,identity:{team:"BOS"}},ev).reason,"nhl_official_box_incomplete");
 a.equal(classify({sport:"NFL",eventId:"x",playerId:1},ev).status,"pending");
});
