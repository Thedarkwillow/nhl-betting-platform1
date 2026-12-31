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

test("official-grader readiness separates usable finals from conflicts, clocks, invalid values, and future rows without settling",()=>{
 const {auditExactFinals}=require("../src/pending-backlog.cjs");
 const now="2026-12-21T16:00:00Z",start="2026-12-20T19:00:00Z",asOf="2026-12-20T14:00:00Z",availableAt="2026-12-21T00:00:00Z";
 const row=(id,over={})=>({sport:"NFL",platform:"PrizePicks",tier:"goblin",eventId:"2026_16_NE_KC",playerId:id,market:"receiving_yards",startAt:start,asOf,line:1.5,outcome:"pending",...over});
 const fin=(id,value,over={})=>({sport:"NFL",eventId:"2026_16_NE_KC",playerId:id,market:"receiving_yards",startAt:start,availableAt,officialFinal:true,value,...over});
 const rows=[row("zero"),row("tie",{line:2}),row("void"),row("conflict"),row("bad"),row("clock"),row("timing"),row("late",{asOf:start}),row("missing"),row("future",{startAt:"2026-12-21T20:00:00Z"}),row("unsupported",{market:"fake_market"}),row("invalid",{eventId:"x"}),row("dedup")];
 const fs=[fin("zero",0),fin("tie",2),fin("void",null,{disposition:"verified_void"}),fin("conflict",2),fin("conflict",3),fin("bad",null),fin("clock",2,{startAt:"2026-12-20T19:05:00Z"}),fin("timing",2,{availableAt:start}),fin("late",2),fin("future",2),fin("dedup",4),fin("dedup",4,{availableAt:"2026-12-21T01:00:00Z"}),fin("dedup",null)];
 const before=JSON.stringify({rows,fs}),out=auditExactFinals(rows,fs,now);
 a.equal(out.rows,13);a.deepEqual(out.counts,{invalid_forecast_clock_or_line:1,future_or_recent_event:1,unsupported_market:1,invalid_identity:1,ready_decided:2,ready_tie:1,ready_verified_void:1,conflicting_exact_finals:1,invalid_exact_final_value:1,exact_start_clock_mismatch:1,exact_final_timing_rule:1,missing_exact_official_final:1});
 a.equal(out.bySport.NFL.ready_decided,2);a.equal(out.byMarket["NFL|receiving_yards"].conflicting_exact_finals,1);a.equal(out.byPlatformTier["NFL|PrizePicks|goblin"].ready_verified_void,1);
 a.equal(out.byStartDate["NFL|2026-12-20"].ready_decided,2);a.equal(JSON.stringify({rows,fs}),before);
 a.equal(/"(playerId|eventId|offerId|player|team)"/.test(JSON.stringify(out)),false);
});
test("future_event rows are split by start clock without changing the bucket",()=>{
 const now="2026-12-31T08:00:00.000Z",at=ms=>new Date(Date.parse(now)+ms).toISOString(),h=3600000;
 const p=(startAt,o={})=>({sport:"NBA",market:"points",eventId:"0022600001",playerId:"p1",platform:"PrizePicks",tier:"goblin",startAt,...o});
 const rows=[p(at(1)),p(at(0)),p(at(-6*h)),p("not a time"),p(null,{sport:"NHL",tier:undefined}),p(at(-6*h-1))];
 const out=classify(rows,[],now),d=out.notOverdueClockDetail;
 a.equal(out.total,6);a.deepEqual(out.byReason,{future_event:5,missing_final:1});
 a.deepEqual(d.totals,{future_scheduled_start:1,recent_scheduled_start:2,unverified_start_clock:2});
 for(const g of [d.bySport,d.byPlatformTier])a.equal(Object.values(g).flatMap(x=>Object.values(x)).reduce((x,y)=>x+y,0),5);
 a.deepEqual(d.byPlatformTier["PrizePicks|goblin"],{future_scheduled_start:1,recent_scheduled_start:2,unverified_start_clock:1});
 a.doesNotMatch(JSON.stringify(d),/p1|0022600001/);
 const bad=classify([p(at(1))],[],"invalid");a.deepEqual(bad.byReason,{future_event:1});a.deepEqual(bad.notOverdueClockDetail.totals,{unverified_start_clock:1});
});
