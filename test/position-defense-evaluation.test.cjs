"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {evaluateMarket,build,DEFAULTS}=require("../src/position-defense-evaluation.cjs");
function rng(seed){let a=seed>>>0;return()=>{a=(a+0x6D2B79F5)|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const T0=Date.parse("2023-09-07T00:00:00Z"),H=864e5;
// 16 teams, 40 RBs, weekly games. defenseEffect multiplies yards allowed by team index.
function world({effect=()=>1,seed=7,weeks=40,noise=8}={}){
 const rnd=rng(seed),rows=[],teams=Array.from({length:16},(_,i)=>"T"+i),base=new Map();
 for(let w=0;w<weeks;w++)for(let g=0;g<8;g++){const home=teams[(g*2+w)%16],away=teams[(g*2+1+w)%16],startAt=new Date(T0+w*7*H+g*3600e3).toISOString();
  for(const [team,opp] of [[home,away],[away,home]])for(let p=0;p<2;p++){const id=team+"_rb"+p;if(!base.has(id))base.set(id,40+rnd()*40);
   rows.push({playerId:id,team,opponent:opp,position:"RB",gameId:"G"+w+"_"+g,startAt,stats:{rushing_yards:Math.max(0,base.get(id)*effect(opp)+(rnd()-.5)*2*noise)}});}}
 return rows;}
test("a real defensive effect is detected on the untouched holdout",()=>{
 const r=evaluateMarket(world({effect:o=>o==="T0"||o==="T1"?1.4:o==="T2"||o==="T3"?.6:1,noise:6}),"rushing_yards",{gates:{minHoldoutRows:50,minHoldoutPlayers:10,minDevelopmentRows:100,minHoldoutDates:3}});
 assert.equal(r.status,"evaluated");assert.ok(r.selectedMinusBaselineMae.meanMaeDifference<0);assert.ok(r.selectedMinusBaselineMae.ci95[1]<0);
});
test("no defensive effect: no claim of improvement",()=>{
 const r=evaluateMarket(world({noise:20}),"rushing_yards",{gates:{minHoldoutRows:50,minHoldoutPlayers:10,minDevelopmentRows:100,minHoldoutDates:3}});
 assert.equal(r.status,"evaluated");assert.ok(!(r.selectedMinusBaselineMae.ci95[1]<0&&r.multiplicityAdjusted.excludesZero));
});
test("insufficient data is reported, not scored",()=>{
 const r=evaluateMarket(world({weeks:3}),"rushing_yards");assert.equal(r.status,"insufficient_data");assert.ok(r.reasons.length);assert.match(r.claim,/no accuracy/);
});
test("future rows cannot change earlier predictions (leakage)",()=>{
 const rows=world(),opts={...DEFAULTS};const a=build(rows,"rushing_yards",opts).scored;
 const cut=Date.parse(rows[Math.floor(rows.length*.6)].startAt);
 const poisoned=rows.map(r=>Date.parse(r.startAt)>cut?{...r,stats:{rushing_yards:9999}}:r),b=build(poisoned,"rushing_yards",opts).scored;
 const early=x=>x.filter(r=>r.t<=cut).map(r=>JSON.stringify([r.playerId,r.t,r.preds]));
 assert.deepEqual(early(a),early(b));
});
test("rows sharing a clock never inform each other",()=>{
 const rows=world(),t0=rows[rows.length-1].startAt,same=rows.filter(r=>r.startAt===t0);
 const mod=rows.map(r=>r.startAt===t0&&r===same[0]?{...r,stats:{rushing_yards:5000}}:r);
 const a=build(rows,"rushing_yards",DEFAULTS).scored.filter(r=>new Date(r.t).toISOString()===t0),b=build(mod,"rushing_yards",DEFAULTS).scored.filter(r=>new Date(r.t).toISOString()===t0&&r.playerId!==same[0].playerId);
 assert.deepEqual(b.map(r=>r.preds),a.filter(r=>r.playerId!==same[0].playerId).map(r=>r.preds));
});
test("holdout poisoning cannot change the selected shrinkage or development error",()=>{
 const rows=world({effect:o=>o==="T0"?1.5:1}),o={gates:{minHoldoutRows:50,minHoldoutPlayers:10,minDevelopmentRows:100,minHoldoutDates:3}};
 const a=evaluateMarket(rows,"rushing_yards",o),last=a.holdout.from;
 const p=evaluateMarket(rows.map(r=>r.startAt.slice(0,10)>=last?{...r,stats:{rushing_yards:r.stats.rushing_yards*3}}:r),"rushing_yards",o);
 assert.equal(p.selectedByDevelopmentMae,a.selectedByDevelopmentMae);assert.deepEqual(p.developmentMae,a.developmentMae);
});
test("multiplicity adjustment widens the interval",()=>{
 const r=evaluateMarket(world({noise:20}),"rushing_yards",{gates:{minHoldoutRows:50,minHoldoutPlayers:10,minDevelopmentRows:100,minHoldoutDates:3}});
 const w=c=>c[1]-c[0];assert.ok(w(r.multiplicityAdjusted.ci)>w(r.selectedMinusBaselineMae.ci95));
});
