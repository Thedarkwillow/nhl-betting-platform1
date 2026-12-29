"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const N=require("../src/near-game-lineup-evidence.cjs"),P=require("../scripts/near-game-lineup-pull.cjs");
const T=Date.parse("2026-12-27T01:00:00Z"),iso=m=>new Date(T+m*60000).toISOString(),D="a".repeat(64);
const g={sport:"NBA",eventId:"1",startAt:iso(24),team:"BOS",opponent:"NYK",playerId:"7",market:"points"};
const row=(playerId,kind,extra={})=>({sport:"NBA",eventId:"1",startAt:iso(24),team:"BOS",playerId,kind,providerStatus:"confirmed",retainedAt:iso(-1),digest:D,...extra});
const held={injuryStatus:"Active",availabilityIds:{teammatesOut:["1"],teammatesQuestionable:[{id:"2",status:"Questionable"},{id:"3",status:"Questionable"}],opponentOut:[]}};
const merge=(rows,d=held,offer=g,o)=>N.merge(offer,d,N.index(rows,iso(0)),o);

test("a confirmed scratch or reported out adds an absence; a dressed teammate stops being questionable",()=>{
 const {decision,lineup}=merge([row("7","nba_published_starter"),row("2","available"),row("3","out"),row("9","out",{team:"NY",reportScope:"nba_official_game_injury_report",providerStatus:"reported"})]);
 assert.deepEqual(decision.availabilityIds,{teammatesOut:["1","3"],teammatesQuestionable:[],opponentOut:["9"]});
 assert.equal(decision.injuryStatus,"Active");assert.equal(lineup.role,"starter");assert.equal(lineup.teamConfirmed,true);assert.equal(lineup.opponentConfirmed,false);
 assert.deepEqual(held.availabilityIds.teammatesOut,["1"]);
});
test("the player's own scratch rules them out; an existing out is never overturned; a conflict changes nothing",()=>{
 assert.equal(merge([row("7","out")]).decision.injuryStatus,"inactive");
 assert.equal(merge([row("7","available")],{...held,injuryStatus:"Out"}).decision.injuryStatus,"Out");
 const c=merge([row("7","available"),row("7","out",{reportScope:"current_team_injury_report",providerStatus:"reported"})]);
 assert.equal(c.decision.injuryStatus,"Active");assert.equal(c.lineup.newlyRuledOut,false);
 assert.deepEqual(merge([row("1","available")]).decision.availabilityIds.teammatesOut,["1"]);
});
test("other games, start clocks, later receipts and expected lineups add nothing; routine scratches are skipped",()=>{
 for(const x of [{eventId:"2"},{startAt:iso(54)},{retainedAt:iso(1)},{sport:"NHL"}])assert.equal(merge([row("7","out",x)]).lineup,null);
 assert.equal(merge([row("7","out",{providerStatus:"expected"})]).decision.injuryStatus,"Active");
 assert.deepEqual(merge([row("3","out")],held,g,{regular:()=>false}).decision.availabilityIds.teammatesOut,["1"]);
});
test("NHL: the opposing confirmed goalie is recorded and another confirmed starter rules out a goalie's saves",()=>{
 const n={...g,sport:"NHL",market:"saves"},own=row("8","confirmed_goalie",{sport:"NHL"}),opp=row("30","confirmed_goalie",{sport:"NHL",team:"NYK"});
 const r=merge([own,opp],null,n).lineup;assert.equal(r.otherGoalieStarts,true);assert.equal(r.opponentGoalie,"30");
 assert.equal(merge([own],null,{...n,market:"sog"}).lineup.otherGoalieStarts,false);
 assert.equal(merge([row("7","confirmed_goalie",{sport:"NHL"})],null,n).lineup.role,"starting_goalie");
});
test("pull times: 22 minutes before a start, at once when just missed, never too late, far ahead or in a protected window",()=>{
 const at=(m,sport="NBA",o)=>P.targets([{sport,startAt:iso(m)}],T,o).map(x=>(x.at-T)/60000);
 assert.deepEqual(at(60),[38]);assert.deepEqual(at(21),[0]);assert.deepEqual(at(19),[]);assert.deepEqual(at(80),[]);
 assert.deepEqual(at(90,"NFL"),[5]);assert.deepEqual(at(60,"NBA",{protectedWindow:()=>true}),[]);
});
test("one job waits for each start group once, rescans nothing twice and survives a held source",async()=>{
 let t=T,priced=0;const slept=[],horizons=[],backups=[];
 const r=await P.run({},{now:()=>t,sleep:async ms=>{slept.push(ms/60000);t+=ms;},starts:async()=>[{sport:"NBA",startAt:iso(30)},{sport:"NHL",startAt:iso(30)},{sport:"NBA",startAt:iso(60)}],
  collect:async()=>{if(horizons.length)throw Error("x y");return {status:"provider_hold",requests:0,paidRequests:0};},backup:async h=>{backups.push(h/60000);throw Error("x y");},prices:async()=>{priced++;return {status:"captured"};},rescore:async h=>{horizons.push(h/60000);t+=120000;return {status:"v5_pregame_archived"};}});
 assert.deepEqual(slept,[8,28]);assert.deepEqual(horizons,[50,50]);assert.deepEqual(backups,[50,50]);assert.equal(priced,2);assert.equal(r.status,"near_game_pulls_completed");assert.equal(r.pulls,2);
 assert.equal((await P.run({},{now:()=>Date.parse("2026-12-26T14:00:00Z"),starts:async()=>{throw Error("read");}})).status,"protected_window_skip");
});
