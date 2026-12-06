"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {summarize,validatePublic}=require("../src/paper-grade-performance.cjs");
const base={platform:"PrizePicks",sport:"NFL",market:"rushing_yards",period:"full_game",eventId:"e",playerId:"p",line:50.5,tier:"standard",model:"m",
 sides:["Higher","Lower"],asOf:"2026-12-06T14:00:00Z",probability:{higher:0.6,lower:0.4,tie:0},baseline:{higher:0.5,lower:0.5,tie:0},outcome:"higher"};
test("same offer frozen in 06 and 09 slots counts once with the earliest frame",()=>{
 const s=summarize([base,{...base,asOf:"2026-12-06T17:00:00Z",probability:{higher:0.2,lower:0.8,tie:0}}],{generatedAt:"2026-12-07T00:00:00Z"});
 a.equal(s.deduplication.uniqueForecasts,1);a.equal(s.overall.correct,1);a.equal(s.overall.rows,1);
});
test("separates correct, incorrect, push, void, pending and no-direction; tiers stay separate",()=>{
 const rows=[base,{...base,playerId:"q",outcome:"lower"},{...base,playerId:"r",outcome:"tie"},{...base,playerId:"s",outcome:"void"},
  {...base,playerId:"t",outcome:"pending"},{...base,playerId:"u",probability:{higher:0.5,lower:0.5,tie:0}},
  {...base,playerId:"v",tier:"goblin",sides:["Higher"],outcome:"higher"},{...base,playerId:"w",tier:"goblin",sides:["Lower"],outcome:"higher"}];
 const s=summarize(rows,{generatedAt:"2026-12-07T00:00:00Z"});
 const o=s.byTier.standard;
 a.deepEqual([o.correct,o.incorrect,o.push,o.void,o.pending,o.noDirection],[1,1,1,1,1,1]);
 a.equal(s.byTier.goblin.correct,1);a.equal(s.byTier.goblin.noDirection,1);
 a.equal(s.overall.rows,8);a.equal(o.hitRate,0.5);
 a.ok(s.byTier.goblin.brier>0&&s.byTier.goblin.pairedBaseline.historicalBrier===0.25);
});
test("conflicting resolved duplicates are excluded and published output has no identifiers",()=>{
 const s=summarize([base,{...base,asOf:"2026-12-06T17:00:00Z",outcome:"lower"}],{generatedAt:"2026-12-07T00:00:00Z"});
 a.equal(s.deduplication.conflictingDuplicatesExcluded,1);a.equal(s.overall.rows,0);
 const good=summarize([base],{generatedAt:"2026-12-07T00:00:00Z"});
 a.ok(validatePublic(good,Date.parse("2026-12-07T01:00:00Z")).t);
 a.throws(()=>validatePublic({...good,paidRequests:1},Date.parse("2026-12-07T01:00:00Z")));
});
test("a pending first frame resolves from a later duplicate without changing the original probability",()=>{
 const s=summarize([{...base,outcome:"pending"},{...base,asOf:"2026-12-06T17:00:00Z",outcome:"higher",actual:70}],{generatedAt:"2026-12-07T00:00:00Z"});
 a.equal(s.overall.correct,1);a.equal(s.overall.pending,0);
});
test("direction and confidence breakdowns separate sports and use the frozen probability",()=>{
 const s=summarize([base,{...base,playerId:"q",sport:"NHL",probability:{higher:0.3,lower:0.7,tie:0},outcome:"lower"},
  {...base,playerId:"r",sport:"NHL",probability:{higher:0.52,lower:0.48,tie:0},outcome:"lower"}],{generatedAt:"2026-12-07T00:00:00Z"});
 a.equal(s.byDirection["NHL|lower"].correct,1);a.equal(s.byDirection["NHL|higher"].incorrect,1);
 a.equal(s.byConfidence["NHL|ge_0.70"].rows,1);a.equal(s.byConfidence["NHL|lt_0.55"].rows,1);
 a.equal(s.byMarketDirection["NFL|rushing_yards|higher"].correct,1);
});
test("overall hit rate is also reported excluding Demons",()=>{
 const rows=[base,{...base,playerId:"b",tier:"goblin",outcome:"lower"},{...base,playerId:"c",tier:"demon",outcome:"lower"},{...base,playerId:"d",tier:"demon",outcome:"lower"}];
 const s=summarize(rows,{generatedAt:"2026-12-07T00:00:00Z"});
 a.equal(s.overall.rows,4);a.equal(s.overallExcludingDemons.rows,2);
 a.equal(s.overallExcludingDemons.hitRate,0.5);a.equal(s.byTier.demon.rows,2);
});
test("secondary NBA threshold report validates only as a non-native secondary source",()=>{
 const {validateSecondary}=require("../src/paper-grade-performance.cjs");
 const good={kind:"public_nba_secondary_threshold_performance_v1",secondarySource:true,source:"The Odds API",nativeOffersVerified:false,platformSettlementVerified:false,paidRequests:0,modelApproved:false,originalPlatformVerified:false,calibrated:false,privateRepoUsed:false,generatedAt:"2026-12-07T00:00:00Z",overall:{},deduplication:{}};
 validateSecondary(good,Date.parse("2026-12-08T00:00:00Z"));
 for(const bad of [{...good,nativeOffersVerified:true},{...good,platformSettlementVerified:true},{...good,source:"PrizePicks"},{...good,note:"offerId 1"}])
  a.throws(()=>validateSecondary(bad,Date.parse("2026-12-08T00:00:00Z")));
});
test("chronological-holdout shrinkage diagnostic is descriptive only, needs 50 rows, and never leaks internals",()=>{
 const {summarize}=require("../src/paper-grade-performance.cjs");
 const mk=n=>Array.from({length:n},(_,i)=>({sport:"NFL",platform:"PrizePicks",market:"m",period:"g",eventId:"e"+i,playerId:"p"+i,line:5.5,tier:"standard",asOf:new Date(1e12+i*1e6).toISOString(),probability:{higher:i%2?0.8:0.3,lower:i%2?0.2:0.7},baseline:{higher:.5,lower:.5},sides:{},outcome:i%3?"higher":"lower"}));
 a.equal(summarize(mk(30),{generatedAt:"2026-12-06T00:00:00Z"}).overall.shrinkDiagnostic,null);
 const d=summarize(mk(120),{generatedAt:"2026-12-06T00:00:00Z"}).overall;
 a.equal(d.shrinkDiagnostic.promotionEligible,false);a.equal(d.shrinkDiagnostic.descriptiveOnly,true);a.equal(d.shrinkDiagnostic.fitRows+d.shrinkDiagnostic.holdoutRows,120);
 a.ok(!JSON.stringify(d).includes("_pl"));
});
