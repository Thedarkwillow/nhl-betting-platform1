"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{lookup}=require("../scripts/v5-player-availability.cjs");
const at="2026-12-26T06:00:00Z",startAt="2026-12-27T00:00:00Z";
const event={sport:"NBA",eventId:"e",startAt,teams:[{code:"BOS",aliases:["Boston"]},{code:"NYK",aliases:["NY"]}],roster:[["1","Al One","BOS"],["2","Bo Two","BOS"],["3","Cy Three","NYK"],["4","Di Four","BOS"]].map(([playerId,name,team])=>({playerId,name,team}))};
const espn=(rows,observedAt="2026-12-26T05:00:00Z")=>({observedAt,rows});
const g=(playerId,o={})=>({sport:"NBA",eventId:"e",playerId,team:playerId==="3"?"NYK":"BOS",opponent:playerId==="3"?"BOS":"NYK",startAt,tier:"goblin",...o});
const run=async(snaps,offer,events=[event])=>{const q=await lookup({},[offer],at,{events,read:async(_,date)=>date==="2026-12-25"?snaps:{}});return [q.forOffer(offer),q.diagnostics.reasons];};
test("any offer gets the player's own report status and the out and questionable players of both teams",async()=>{
 const snaps={NBA:espn([{name:"Bo Two",team:"BOS",status:"Out"},{name:"Cy Three",team:"NY",status:"Out"},{name:"Di Four",team:"BOS",status:"Day-To-Day"}])};
 const [d]=await run(snaps,g("1"));a.equal(d.injuryStatus,"not_listed");
 a.deepEqual(d.availabilityIds,{teammatesOut:["2"],teammatesQuestionable:[{id:"4",status:"Day-To-Day"}],opponentOut:["3"]});
 a.equal((await run(snaps,g("2")))[0].injuryStatus,"Out");
});
test("another day's official NBA report is not applied to this game",async()=>{
 const official=report=>({NBAOfficial:{...espn([{name:"Al One",team:"BOS",status:"Out"}]),report,notSubmitted:[]},NBA:espn([])});
 a.equal((await run(official("Injury-Report_2026-12-25_10_30PM.pdf"),g("1")))[0].injuryStatus,"not_listed");
 a.equal((await run(official("Injury-Report_2026-12-26_01_00AM.pdf"),g("1")))[0].injuryStatus,"Out");
});
test("no usable report, an unknown player or a moved game is not counted as a check",async()=>{
 a.deepEqual(await run({},g("1")),[null,{no_report:1}]);
 a.deepEqual(await run({NBA:espn([],"2026-12-25T17:00:00Z")},g("1")),[null,{no_report:1}]);
 a.deepEqual(await run({NBA:espn([])},g("9")),[null,{player_not_on_current_roster:1}]);
 a.deepEqual(await run({NBA:espn([])},g("1",{startAt:"2026-12-27T01:00:00Z"})),[null,{no_current_game_roster:1}]);
});
