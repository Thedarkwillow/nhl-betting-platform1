"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const X=require("../src/sportsbook-discrepancy-research.cjs");
test("margin removal and exact-line consensus, never later quotes",()=>{
 a.ok(Math.abs(X.devig(1.8,2.0)-0.5263)<1e-3);
 const g=[];const quotes=[];
 for(let i=0;i<40;i++){const asOf="2026-12-1"+(i%3)+"T14:00:00Z";
  g.push({platform:"PrizePicks",sport:"NBA",market:"points",eventId:"e"+i,playerId:"p"+i,line:20.5,tier:"standard",asOf,outcome:i%4?"higher":"lower",probability:{higher:0.55,lower:0.45,tie:0},baseline:{higher:0.5,lower:0.5,tie:0}});
  quotes.push({sport:"NBA",market:"points",eventId:"e"+i,playerId:"p"+i,book:"draftkings",line:20.5,overPrice:1.6,underPrice:2.3,observedAt:asOf.replace("14:00","13:35")});
  quotes.push({sport:"NBA",market:"points",eventId:"e"+i,playerId:"p"+i,book:"fanduel",line:20.5,overPrice:3,underPrice:1.3,observedAt:asOf.replace("14:00","15:00")});}
 const s=X.study(g,quotes);
 a.equal(s.rowsWithExactLineQuote,40);a.equal(s.identicalRowComparison.all.sportsbook.n,40);
 a.ok(s.identicalRowComparison.all.sportsbook.brier<s.identicalRowComparison.all.historical.brier);
 a.equal(s.followTheBooks["bookLean>=0.05"].hitRate,0.75);
 a.ok(X.validatePublic(X.report(g,quotes,{generatedAt:"x",quoteSources:{}})));
});
test("Underdog variant implied probability from multipliers",()=>{
 a.ok(Math.abs(X.underdogImplied({platform:"Underdog",nativeOffer:{selections:[{side:"higher",payoutMultiplier:0.8},{side:"lower",payoutMultiplier:1.2}]}})-0.6)<1e-9);
 a.equal(X.underdogImplied({platform:"Underdog",nativeOffer:{selections:[{side:"higher",payoutMultiplier:1},{side:"lower",payoutMultiplier:1}]}}),null);
});
test("Underdog variant price applied to the matching PrizePicks Standard offer, same slot only",()=>{
 const base={sport:"NHL",market:"sog",eventId:"e",playerId:"p",line:2.5,slot:"06",asOf:"2026-12-10T14:00:00Z",outcome:"higher",probability:{higher:0.5,lower:0.5}};
 const g=[{...base,platform:"Underdog",tier:"native_variant",nativeOffer:{selections:[{side:"higher",payoutMultiplier:0.8},{side:"lower",payoutMultiplier:1.2}]}},{...base,platform:"PrizePicks",tier:"standard"},
  {...base,eventId:"f",platform:"PrizePicks",tier:"standard"}];
 const s=X.study(g,[]);a.equal(s.underdogVariantOnPrizePicksStandard.rows,1);a.equal(s.underdogVariantOnPrizePicksStandard.followUnderdogLean05.hitRate,1);
});
