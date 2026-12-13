"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {classify}=require("../src/pending-backlog.cjs");
test("pending rows are classified by reason",()=>{
 const now="2026-12-10T12:00:00Z",f=(e,p,m,s="2026-12-09T00:00:00Z")=>({sport:"NHL",eventId:e,playerId:p,market:m,startAt:s,availableAt:"2026-12-09T06:00:00Z",officialFinal:true,value:1});
 const finals=[f("2026020100","1","sog"),f("2026020100","2","sog"),f("2026020099","3","sog","2026-12-08T00:00:00Z")];
 const r=(e,p,m,s="2026-12-09T00:00:00Z")=>({sport:"NHL",platform:"PrizePicks",tier:"standard",eventId:e,playerId:p,market:m,startAt:s,outcome:"pending"});
 const out=classify([r("2026020101","1","sog","2026-12-10T08:00:00Z"),r("2026020102","1","sog"),r("2026020100","9","sog"),r("2026020100","1","hits"),r("2026020100","3","sog"),r("x","1","sog")],finals,now);
 a.deepEqual(out.byReason,{future_event:1,missing_final:1,identity_failure:2,unresolved_settlement:2});
 a.deepEqual(out.settlementDetail.NHL,{player_never_seen_in_finals:1,player_in_game_market_missing:1,player_absent_from_game_final:1,event_id_outside_official_namespace:1});
});
test("unresolved settlement separates an available exact final from a missing market, with market and date breakdowns",()=>{
 const now="2026-12-10T12:00:00Z",f=(p,m,e="2026020100")=>({sport:"NHL",eventId:e,playerId:p,market:m,startAt:"2026-12-09T00:00:00Z",availableAt:"2026-12-09T06:00:00Z",officialFinal:true,value:1});
 const r=(p,m,s="2026-12-09T00:00:00Z")=>({sport:"NHL",platform:"PrizePicks",tier:"demon",eventId:"2026020100",playerId:p,market:m,startAt:s,outcome:"pending"});
 const out=classify([r("1","sog"),r("1","saves"),r("1","hits"),r("2","sog"),r("1","sog","2026-12-09T01:00:00Z")],[f("1","sog"),f("1","hits"),f("2","sog","2026020099")],now);
 a.deepEqual(out.settlementDetail.NHL,{player_in_game_final_available:2,player_in_game_market_missing:1,player_absent_from_game_final:1,start_clock_mismatch:1});
 a.deepEqual(out.settlementMarkets.NHL,{"sog|player_in_game_final_available":1,"saves|player_in_game_market_missing":1,"hits|player_in_game_final_available":1,"sog|player_absent_from_game_final":1,"sog|start_clock_mismatch":1});
 a.deepEqual(out.settlementStartDates.NHL,{"2026-12-09":5});
 a.equal(/"(playerId|eventId|offerId|player|team)"/.test(JSON.stringify(out)),false);
});
