"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {prepareIdentities}=require("../assets/current-prop-research.js");
const {rosterJoin}=require("../scripts/morning-board-identity-join.cjs");
const {exactOffers}=require("../scripts/morning-paper-research.cjs");
const at="2026-12-21T14:05:00Z",start="2026-12-22T00:00:00.000Z",late="2026-12-22T00:10:00.000Z";
const roster=[{playerId:"1",name:"Alpha One",team:"BOS",position:"G",jersey:"11"}];
const event=(o={})=>({sport:"NBA",source:"Independent event roster test",eventId:"e1",startAt:start,observedAt:"2026-12-21T13:00:00Z",teams:[{code:"BOS"},{code:"NYK"}],roster,...o});
const identity=(o={})=>({sport:"NBA",player:"Alpha One",team:"BOS",opponent:"NYK",startAt:late,observedAt:at,position:"G",...o});
const run=(events,o={},clock=at)=>prepareIdentities({identityEvents:events,offers:[identity(o)]},clock)[0];
const missed=(events,o,clock)=>{const r=run(events,o,clock);a.equal(r.offer,undefined);a.equal(r.status,"identity_event_not_matched");};
test("an NBA offer listed exactly 10 minutes late takes the scheduled start and keeps the listed one",()=>{
 const r=run([event()]);
 a.equal(r.offer.eventId,"e1");a.equal(r.offer.startAt,start);a.equal(r.offer.listedStartAt,late);
 a.equal(r.evidence.startMatch,"nba_listed_ten_minutes_after_schedule");
});
test("an exact start is preferred and its result carries no new fields",()=>{
 const r=run([event(),event({eventId:"e2",startAt:late})]);
 a.equal(r.offer.eventId,"e2");a.equal("listedStartAt" in r.offer,false);a.equal("startMatch" in r.evidence,false);
 a.equal(run([event()],{startAt:start}).offer.startAt,start);
});
test("any other gap, direction, sport or team pair stays unmatched",()=>{
 for(const startAt of ["2026-12-22T00:09:00.000Z","2026-12-22T00:11:00.000Z","2026-12-22T00:10:00.001Z","2026-12-21T23:50:00.000Z"])missed([event()],{startAt});
 for(const sport of ["NHL","NFL"])missed([event({sport})],{sport});
 missed([event()],{opponent:"MIA"});
});
test("a rescheduled game never matches through an older snapshot",()=>{
 missed([event(),event({startAt:"2026-12-22T00:30:00.000Z",observedAt:"2026-12-21T13:30:00Z"})]);
 a.equal(run([event(),event({observedAt:"2026-12-21T13:30:00Z"})]).offer.eventId,"e1");
});
test("two events for the pair at the scheduled start are ambiguous, and roster rules still apply",()=>{
 a.equal(run([event(),event({eventId:"e2"})]).status,"identity_event_ambiguous");
 a.equal(run([event()],{player:"Beta Two"}).status,"identity_player_not_matched");
 a.equal(run([event()],{position:"C"}).status,"identity_roster_fields_conflict");
});
test("the scheduled start, not the listed one, is the pregame cutoff",()=>{
 missed([event()],{observedAt:"2026-12-22T00:05:00Z"},"2026-12-22T00:05:00Z");
});
test("joined and frozen offers carry the scheduled start; exact offers are unchanged",()=>{
 const offer=(offerId,startAt)=>({offerId,providerPlayerId:"p1",providerEventId:"g-"+offerId,identity:identity({startAt}),market:"rebounds",period:"full_game",line:4.5,tier:"standard",sides:["Higher","Lower"]});
 const rows=[offer("late",late),offer("exact",start)];
 const joined=rosterJoin("NBA",rows,[event()],at).resolved;
 a.deepEqual(joined.map(x=>[x.offerId,x.startAt,x.listedStartAt]),[["late",start,late],["exact",undefined,undefined]]);
 a.equal("startAt" in joined[1],false);
 const out=exactOffers(rows,"NBA",[event()],at);
 a.deepEqual(out.map(x=>[x.offerId,x.startAt,x.listedStartAt]),[["late",start,late],["exact",start,undefined]]);
 a.equal("listedStartAt" in out[1],false);
});
