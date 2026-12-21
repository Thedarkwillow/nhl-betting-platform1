"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const OT=require("../src/odds-threshold-slice.cjs"),Q=require("../src/model-qualification.cjs");
const base={book:"prizepicks",sport:"NBA",period:"full_game",operatorSettlementVerified:false,tierVerified:false,nativeEventId:"0022600100",nativePlayerId:1629029,market:"points",statLine:24.5,team:"DAL",opponent:"PHX",startAt:"2026-12-12T02:00:00Z",shadowProbability:{higher:.55,lower:.45,tie:0}};
test("offers: PrizePicks-labelled NBA only, one per threshold, earliest freeze kept, never native",()=>{
 const o=OT.offers([{...base,side:"higher",asOf:"2026-12-11T17:05:00Z"},{...base,side:"lower",asOf:"2026-12-11T14:05:00Z"},{...base,book:"underdog",asOf:"2026-12-11T14:05:00Z"},{...base,tierVerified:true,asOf:"2026-12-11T14:00:00Z"}]);
 a.equal(o.length,1);a.equal(o[0].asOf,"2026-12-11T14:05:00Z");a.equal(o[0].platform,OT.PLATFORM);a.equal(o[0].tier,"unclassified");a.equal(o[0].playerId,"1629029");a.equal(o[0].line,24.5);a.match(o[0].offerId,/^oddsapi-[a-f0-9]{24}$/);a.equal(o[0].secondarySource,true);
});
test("baseline uses only prior finals archived before the freeze; fewer than 7 is null",()=>{
 const [o]=OT.offers([{...base,side:"higher",asOf:"2026-12-11T14:05:00Z"}]);
 const g=(i,v,avail)=>({sport:"NBA",market:"points",playerId:"1629029",eventId:"e"+i,startAt:new Date(Date.parse("2026-11-01T02:00:00Z")+i*86400000).toISOString(),availableAt:avail??"2026-12-01T00:00:00Z",value:v,officialFinal:true});
 const six=Array.from({length:6},(_,i)=>g(i,30));a.equal(OT.baseline(o,six),null);
 const late=[...six,g(7,30,"2026-12-11T20:00:00Z")];a.equal(OT.baseline(o,late),null);
 const b=OT.baseline(o,[...six,g(8,10)]);a.ok(b&&Math.abs(b.higher-(1+6)/(2+7))<1e-12);
});
test("qualification uses the snapshot-archived pregame baseline for secondary rows only",()=>{
 const asOf="2026-12-11T14:05:00Z",start="2026-12-12T02:00:00Z";
 const snaps=[{readbackAt:"2026-12-11T16:00:00Z",revisions:{v1:"bfc753a139e7ba6e"},rows:[
  {platform:OT.PLATFORM,sport:"NBA",tier:"unclassified",market:"points",line:24.5,offerId:"oddsapi-x",asOf,startAt:start,pHigher:{v1:.6},secondarySource:true,historicalHigher:.4},
  {platform:"PrizePicks",sport:"NBA",tier:"standard",market:"points",line:24.5,offerId:"native",asOf,startAt:start,pHigher:{v1:.6},historicalHigher:.4}]}];
 const grade=(platform,offerId,tier)=>({platform,sport:"NBA",market:"points",line:24.5,offerId,asOf,startAt:start,eventId:"0022600100",playerId:"1629029",period:"full_game",tier,outcome:"higher",actual:30,officialFinalAt:"2026-12-12T06:00:00Z"});
 const grades=[grade(OT.PLATFORM,"oddsapi-x","unclassified"),grade("PrizePicks","native","standard")];
 const s=Q.evaluate(snaps,grades);a.equal(s.length,1);a.equal(s[0].platform,OT.PLATFORM);a.equal(s[0].historicalBrier,0.36);
 a.equal(s.rejected.byGroup["PrizePicks|NBA|standard"].missingBaseline,1);
});
