"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {buildContext,weatherFlags}=require("../src/upcoming-context-shadow.cjs");
const T0=Date.parse("2026-09-10T00:00:00Z"),H=864e5;
function hist(){const rows=[],teams=Array.from({length:16},(_,i)=>"T"+i);
 for(let w=0;w<14;w++)for(let g=0;g<8;g++){const h=teams[(g*2+w)%16],a=teams[(g*2+1+w)%16],startAt=new Date(T0+w*7*H+g*3600e3).toISOString();
  for(const [team,opp] of [[h,a],[a,h]])for(let p=0;p<2;p++)rows.push({playerId:team+p,team,opponent:opp,position:"RB",gameId:"G"+w+g,startAt,stats:{rushing_yards:50+(opp==="T0"?30:0),carries:12,receiving_yards:10,receptions:2,targets:3,passing_yards:0}});}
 return rows;}
const asOf=new Date(T0+14*7*H).toISOString();
const games=[{gameId:"U1",startAt:new Date(T0+14*7*H+1*H).toISOString(),home:"T1",away:"T0",completedScoreObserved:false},
 {gameId:"U2",startAt:new Date(T0+14*7*H+3*H).toISOString(),home:"T2",away:"T3",completedScoreObserved:false},
 {gameId:"FAR",startAt:new Date(T0+40*7*H).toISOString(),home:"T4",away:"T5",completedScoreObserved:false},
 {gameId:"DONE",startAt:new Date(T0).toISOString(),home:"T6",away:"T7",completedScoreObserved:true}];
test("only games inside the horizon that are not completed appear; projections are never changed",()=>{
 const c=buildContext({games,history:hist(),asOf});assert.deepEqual(c.games.map(g=>g.gameId),["U1","U2"]);assert.equal(c.shadowOnly,true);assert.equal(c.projectionsChanged,false);
});
test("DvP factor reflects the opposing defense, shrunk toward 1 and clamped",()=>{
 const c=buildContext({games,history:hist(),asOf}),g=c.games.find(x=>x.gameId==="U1");
 const f=g.defenseVersusPosition.T1.byMarket.rushing_yards.RB;assert.equal(f.shrinkK,32);assert.ok(f.factor>1&&f.factor<=1.3);assert.ok(f.factor<f.rawRatio);
 assert.equal(g.defenseVersusPosition.T1.facingDefense,"T0");
});
test("history at or after asOf is ignored (no hindsight)",()=>{
 const h=hist(),late=h.map(r=>Date.parse(r.startAt)>=Date.parse(asOf)?{...r,stats:{...r.stats,rushing_yards:9999}}:r);
 assert.deepEqual(buildContext({games,history:h,asOf}),buildContext({games,history:late,asOf}));
});
test("markets without a multiplicity-surviving holdout win are not called validated",()=>{
 const ok={markets:{rushing_yards:{status:"evaluated",selectedMinusBaselineMae:{ci95:[-.3,-.1]},multiplicityAdjusted:{excludesZero:false}}}};
 assert.equal(buildContext({games,history:hist(),asOf,validation:ok}).marketValidation.rushing_yards,"not_distinguishable_from_baseline");
 ok.markets.rushing_yards.multiplicityAdjusted.excludesZero=true;
 assert.equal(buildContext({games,history:hist(),asOf,validation:ok}).marketValidation.rushing_yards,"validated_retrospective");
 assert.equal(buildContext({games,history:hist(),asOf}).marketValidation.rushing_yards,"unvalidated");
});
test("weather is a descriptive flag only, with no numeric adjustment field",()=>{
 const f=weatherFlags({windMinMph:18,windMaxMph:24,temperatureF:28,precipitationType:"wintry",precipitationProbabilityPct:70,issuedAt:"x"});
 assert.deepEqual(f.flags,["wind20Plus","wintry","freezing"]);assert.ok(!("adjustment" in f)&&!("factor" in f));
 assert.equal(weatherFlags(undefined).status,"no_verified_forecast");
});
