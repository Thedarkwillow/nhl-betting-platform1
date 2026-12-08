"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const L=require("../src/research-lineup-engine.cjs");
const leg=(id,p,o={})=>({id,playerId:id,gameId:"g"+id,team:"T"+id,probability:p,tier:"standard",...o});

test("independent 2-pick PrizePicks power matches the closed form",()=>{
 const e=L.evaluateLineup({platform:"PrizePicks",playType:"power",legs:[leg("a",0.6),leg("b",0.6)],sims:60000});
 assert.equal(e.status,"evaluated");assert.equal(e.actionable,false);assert.equal(e.researchOnly,true);
 assert.ok(Math.abs(e.jointAllHit-0.36)<0.01,String(e.jointAllHit));
 assert.ok(Math.abs(e.expectedValueAtZeroUnknownCorrelation-(0.36*3-1))<0.04,String(e.expectedValueAtZeroUnknownCorrelation));assert.ok(e.expectedValue<=e.expectedValueAtZeroUnknownCorrelation);
 assert.match(e.label,/Research only/);
});
test("positive same-game correlation raises the all-hit probability above independence",()=>{
 const legs=[leg("a",0.6,{gameId:"g1",team:"X"}),leg("b",0.6,{gameId:"g1",team:"X2"})];
 const ind=L.evaluateLineup({platform:"PrizePicks",legs,sims:40000});
 const cor=L.evaluateLineup({platform:"PrizePicks",legs,correlations:{opponentsSameGame:0.5},sims:40000});
 assert.ok(cor.jointAllHit>ind.jointAllHit+0.03);
 assert.deepEqual(ind.correlationsUnknown,["opponentsSameGame"]);assert.deepEqual(cor.correlationsUnknown,[]);assert.deepEqual(ind.correlationsAssumedZero,[]);
});
test("pushes reduce the lineup; below two live picks is a refund",()=>{
 const e=L.evaluateLineup({platform:"PrizePicks",playType:"power",legs:[leg("a",0.5,{push:0.5}),leg("b",0.5,{push:0.5}),leg("c",0.5)],sims:40000});
 assert.equal(e.status,"evaluated");assert.ok(Number.isFinite(e.expectedValue));
 assert.deepEqual(L.multiplier("PrizePicks","power",1,1,["standard"]),{value:1,refund:true});
});
test("platform restrictions and unverified payouts",()=>{
 assert.deepEqual(L.evaluateLineup({platform:"PrizePicks",legs:[leg("a",0.6),leg("a",0.6)]}).restrictions.includes("same_player_twice"),true);
 assert.ok(L.evaluateLineup({platform:"PrizePicks",legs:[leg("a",0.6,{team:"X"}),leg("b",0.6,{team:"X"})]}).restrictions.includes("needs_two_teams"));
 const ud3=L.evaluateLineup({platform:"Underdog",playType:"standard",legs:[leg("a",0.6),leg("b",0.6),leg("c",0.6)],sims:2000});
 assert.equal(ud3.expectedValue,null);assert.match(ud3.payoutBasis,/unverified/);
 const demon=L.evaluateLineup({platform:"PrizePicks",legs:[leg("a",0.6,{tier:"demon"}),leg("b",0.6)],sims:2000});
 assert.equal(demon.expectedValue,null);
});
test("model uncertainty produces an EV interval; ranking stays research only",()=>{
 const e=L.evaluateLineup({platform:"PrizePicks",legs:[leg("a",0.62,{sd:0.04}),leg("b",0.58,{sd:0.04}),leg("c",0.55,{sd:0.05})],sims:8000,uncertaintyDraws:60});
 assert.ok(e.expectedValueInterval90[0]<e.expectedValueAtZeroUnknownCorrelation&&e.expectedValueAtZeroUnknownCorrelation<e.expectedValueInterval90[1]);
 const r=L.rankCombinations({platform:"PrizePicks",playType:"power",legs:[leg("a",0.7),leg("b",0.5),leg("c",0.6),leg("d",0.4)],size:2,sims:3000});
 assert.equal(r.actionable,false);assert.deepEqual(r.top[0].legs,["a","c"]);assert.equal(r.evaluated,6);
});
test("non positive-definite correlations are rejected",()=>{
 const legs=[leg("a",0.5,{gameId:"g",team:"X"}),leg("b",0.5,{gameId:"g",team:"X"}),leg("c",0.5,{gameId:"g",team:"Y"})];
 const e=L.evaluateLineup({platform:"PrizePicks",legs,correlations:{sameTeamSameGame:-0.9,opponentsSameGame:0.9}});
 assert.equal(e.status,"correlation_not_positive_definite");
});

test("unknown same-game correlation yields an EV range and calibration sensitivity is reported",()=>{
 const legs=[leg("a",0.62,{gameId:"g1",team:"X"}),leg("b",0.6,{gameId:"g1",team:"Y"})];
 const e=L.evaluateLineup({platform:"PrizePicks",legs,sims:20000});
 assert.deepEqual(e.expectedValueAcrossUnknownCorrelation.relations,["opponentsSameGame"]);
 assert.ok(e.expectedValueAcrossUnknownCorrelation.max>e.expectedValueAcrossUnknownCorrelation.min);
 assert.match(e.expectedValueConditional,/conditional/);
 assert.ok(e.calibrationSensitivity.shrink50<e.expectedValueAtZeroUnknownCorrelation&&e.calibrationSensitivity.minus5pts<e.calibrationSensitivity.minus2pts);
 const known=L.evaluateLineup({platform:"PrizePicks",legs,correlations:{opponentsSameGame:0.1},sims:4000});
 assert.equal(known.expectedValueAcrossUnknownCorrelation,null);
});

test("every size from 2 to 6 evaluates, and unknown correlations are never silently zero",()=>{
 for(let n=2;n<=6;n++){
  const legs=Array.from({length:n},(_,i)=>leg("p"+i,0.58,{gameId:"g"+Math.floor(i/2),team:"T"+i}));
  for(const playType of ["power","flex"]){
   const e=L.evaluateLineup({platform:"PrizePicks",playType,legs,sims:6000});
   if(e.status!=="evaluated"||e.expectedValue===null)continue;
   assert.ok(e.correlationsUnknown.length>0);assert.deepEqual(e.correlationsAssumedZero,[]);
   assert.equal(e.expectedValue,Math.min(e.expectedValueAcrossUnknownCorrelation.min,e.expectedValueAtZeroUnknownCorrelation));
   assert.match(e.expectedValueBasis,/worst case/);
   assert.equal(e.hitCountDistribution.length,n+1);
  }
 }
 const sizes=[2,3,4,5,6].map(n=>L.evaluateLineup({platform:"PrizePicks",playType:"power",legs:Array.from({length:n},(_,i)=>leg("q"+i,0.6)),sims:3000}).expectedValue);
 assert.ok(sizes.every(v=>v===null||Number.isFinite(v)));assert.ok(sizes.filter(Number.isFinite).length>=4,JSON.stringify(sizes));
 assert.ok(L.evaluateLineup({platform:"PrizePicks",legs:Array.from({length:7},(_,i)=>leg("r"+i,0.6))}).restrictions.includes("size_outside_2_6"));
});
