"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {reconcile}=require("../scripts/reconcile-nov29-dec01-pending.cjs");
const at="2026-12-02T23:55:00Z",asOf="2026-11-29T17:15:00Z",startAt="2026-11-29T23:00:00Z",availableAt="2026-11-30T03:00:00Z";
const r={sport:"NBA",market:"points",playerId:"p",eventId:"g",offerId:"offer",platform:"PrizePicks",slot:"09",asOf,startAt,line:20.5};
const final={sport:r.sport,market:r.market,playerId:r.playerId,eventId:r.eventId,startAt,availableAt,value:24,officialFinal:true};
test("only pending forecasts are reconciled from exact final stats",()=>{
 const fixed={...r,offerId:"already"},f={rows:[r,fixed]},previous=[{...r,outcome:"pending"},{...fixed,outcome:"lower",actual:16}];
 const x=reconcile(f,previous,[final],at);
 a.equal(x.pendingBefore,1);a.equal(x.newlyResolved,1);a.equal(x.corrections[0].outcome,"higher");a.equal(x.corrections[0].actual,24);
 a.equal(previous[1].outcome,"lower");a.equal(f.rows[0].outcome,undefined);
});
test("missing, conflicting and wrong-clock finals remain pending; original mismatch fails closed",()=>{
 const f={rows:[r]},previous=[{...r,outcome:"pending"}];
 a.equal(reconcile(f,previous,[],at).counts.event_missing_from_accepted_final_history,1);
 a.equal(reconcile(f,previous,[{...final,playerId:"other"}],at).counts.player_missing_from_accepted_final_history,1);
 a.equal(reconcile(f,previous,[final,{...final,value:17}],at).stillPending,1);
 a.equal(reconcile(f,previous,[{...final,startAt:"2026-11-29T23:30:00Z"}],at).stillPending,1);
 a.throws(()=>reconcile(f,[{...previous[0],line:19.5}],[final],at),/assessment_original_mismatch/);
});
