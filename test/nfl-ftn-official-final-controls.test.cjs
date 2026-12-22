"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),C=require("../scripts/nfl-ftn-official-final-controls.cjs");
const now=Date.parse("2026-12-22T04:00:00Z"),team=x=>["A","B","C"].includes(x)?x:null,game="2026_16_AA_BB";
const a={eventId:game,team:"A",opponent:"B",startAt:"2026-12-21T21:00:00Z",attempts:30,carries:20,dropbacks:33},b={...a,team:"B",opponent:"A"};
const packet={season:2026,sourceDigest:"a".repeat(64),observedAt:"2026-12-22T02:00:00Z",readbackAt:"2026-12-22T03:00:00Z",teams:[a,b]};
test("only reciprocal same-publisher reconciled game-team rows export, single-sided finals are withheld",()=>{
 assert.equal(C.controls(packet,team,now).pairs.length,1);
 assert.equal(C.controls({...packet,teams:[a]},team,now).pairs.length,0);
 for(const bad of [{...packet,teams:[a,a]},{...packet,teams:[a,{...b,opponent:"C"}]},{...packet,sourceDigest:"missing"},{...packet,readbackAt:"2026-12-22T05:00:00Z"}])assert.throws(()=>C.controls(bad,team,now));
});
test("bounded eight receipt lookups, no data from a missing receipt",async()=>{
 let calls=0;const r=await C.collect({}, {now,readDay:async()=>++calls===1?packet:null,canonical:team,aliases:{A:"A",B:"B"}});
 assert.equal(calls,8);assert.equal(r.packets.length,1);assert.equal(r.modelApproved,false);assert.equal(r.controlLineage,"nflverse_player_team_stats_same_pbp_workflow");assert.equal(r.independentOfficialFinalVerified,false);
});
