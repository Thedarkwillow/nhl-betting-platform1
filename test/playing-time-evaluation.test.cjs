"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {evaluate,clean,build,metrics,DEFAULTS}=require("../src/playing-time-evaluation.cjs");
function rng(seed){let a=seed;return()=>{a=(a*1664525+1013904223)%4294967296;return a/4294967296;};}
const iso=d=>new Date(Date.UTC(2026,0,1)+d*86400000).toISOString();
// players play every other day; value = player level + noise (+ optional regime change after `shiftAt`)
function series({players=60,games=45,noise=2,shiftAt=null,shift=0,seed=7}={}){
 const r=rng(seed),rows=[];
 for(let p=0;p<players;p++){const level=20+r()*14;
  for(let g=0;g<games;g++){const day=g*2+(p%2);let v=level+(r()-.5)*2*noise;if(shiftAt!=null&&g>=shiftAt)v+=shift;rows.push({playerId:"p"+p,eventId:"e"+p+"-"+g,startAt:iso(day),value:Math.max(0,v)});}}
 return rows;
}
test("metrics: MAE, RMSE and signed bias are exact on a hand-checked case",()=>{
 const rows=[{playerId:"a",value:10,preds:{X:12}},{playerId:"a",value:10,preds:{X:8}},{playerId:"b",value:20,preds:{X:23}}];
 const m=metrics(rows,"X");assert.equal(m.n,3);assert.equal(m.players,2);
 assert.equal(m.mae,2.3333);assert.equal(m.rmse,Math.sqrt((4+4+9)/3).toFixed(4)*1);assert.equal(m.bias,1);   // (+2 -2 +3)/3
});
test("a forecast only sees strictly earlier rows: editing any later value cannot change an earlier prediction",()=>{
 const rows=series({players:5,games:20}),a=build(clean(rows).rows,{...DEFAULTS}).scored;
 const edited=rows.map(r=>r.eventId==="e2-15"||r.eventId==="e2-19"?{...r,value:r.value+500}:r);
 const b=build(clean(edited).rows,{...DEFAULTS}).scored;
 const target=a.find(r=>r.eventId==="e2-12");assert.deepEqual(b.find(r=>r.eventId==="e2-12").preds,target.preds);
 assert.notDeepEqual(b.find(r=>r.eventId==="e2-16").preds,a.find(r=>r.eventId==="e2-16").preds,"later rows legitimately change");
});
test("rows sharing one start clock never inform each other",()=>{
 const rows=[];for(let g=0;g<6;g++)rows.push({playerId:"a",eventId:"g"+g,startAt:iso(g),value:10});
 rows.push({playerId:"a",eventId:"x",startAt:iso(10),value:99},{playerId:"a",eventId:"y",startAt:iso(10),value:10});   // outlier sorts first
 const s=build(clean(rows).rows,{...DEFAULTS}).scored.filter(r=>r.startAt===undefined&&r.t===Date.parse(iso(10)));
 assert.equal(s.length,2);for(const r of s)assert.equal(r.preds.L5,10,"same-clock sibling value 99 must not leak into its sibling or itself");
});
test("cold starts are counted and never scored",()=>{
 const rows=series({players:3,games:8}),{scored,cold}=build(clean(rows).rows,{...DEFAULTS});
 assert.equal(cold.insufficientHistory,3*DEFAULTS.minHistory);assert.equal(scored.length,3*(8-DEFAULTS.minHistory));
});
test("invalid rows and conflicting duplicates are excluded, exact duplicates counted, nothing is invented",()=>{
 const rows=[{playerId:"a",eventId:"1",startAt:iso(0),value:5},{playerId:"a",eventId:"1",startAt:iso(0),value:5},
  {playerId:"a",eventId:"2",startAt:iso(1),value:5},{playerId:"a",eventId:"2",startAt:iso(1),value:6},
  {playerId:"a",eventId:"3",startAt:"bad",value:5},{playerId:"a",eventId:"4",startAt:iso(3),value:NaN},{playerId:"a",eventId:"5",startAt:iso(4),value:-1}];
 const c=clean(rows);assert.equal(c.rows.length,1);
 assert.deepEqual(c.excluded,{invalid:3,conflictingDuplicate:1,exactDuplicate:1});
});
test("small samples return insufficient_data with reasons and no accuracy claim",()=>{
 const r=evaluate(series({players:6,games:12}));
 assert.equal(r.status,"insufficient_data");assert.ok(r.reasons.length>=1);assert.equal(r.candidates,null);assert.equal(r.holdout,null);assert.match(r.claim,/no accuracy is reported/);
 assert.equal(evaluate([]).status,"insufficient_data");assert.equal(evaluate(null).status,"insufficient_data");
});
const big=series({players:80,games:45});
test("chronological split: train < validation < holdout by date with no overlap",()=>{
 const r=evaluate(big);assert.equal(r.status,"evaluated");
 const s=r.split;assert.ok(s.trainThroughDate<s.validationThroughDate&&s.validationThroughDate<s.holdoutFromDate);
 assert.equal(r.split.rows.train+r.split.rows.validation+r.split.rows.holdout,r.scoredRows);
});
test("holdout outcomes cannot change candidate selection or any development metric",()=>{
 const base=evaluate(big),cut=base.split.holdoutFromDate;
 const poisoned=evaluate(big.map(r=>r.startAt.slice(0,10)>=cut?{...r,value:r.value*3+11}:r));
 assert.equal(poisoned.selected.candidate,base.selected.candidate);
 assert.deepEqual(poisoned.candidates.development,base.candidates.development);
 assert.notDeepEqual(poisoned.candidates.holdout,base.candidates.holdout);
});
test("input order does not matter (deterministic including the seeded bootstrap)",()=>{
 const shuffled=[...big].sort((a,b)=>(a.eventId<b.eventId?1:-1));
 assert.deepEqual(evaluate(shuffled),evaluate(big));
});
test("stationary workload: no recent-window advantage is claimed over the long baseline",()=>{
 const r=evaluate(big);
 assert.ok(r.recentVsLongBaseline.ci95[1]>=0,"L5 should not significantly beat L20 when nothing changes");
 assert.doesNotMatch(r.verdict,/beats the baseline/);
});
test("a real workload regime change is detected: recent windows beat the long baseline on the holdout",()=>{
 const r=evaluate(series({players:80,games:45,shiftAt:30,shift:6,noise:1.5}));
 assert.equal(r.status,"evaluated");
 const d=r.pairedVsBaseline.L5;assert.ok(d.meanMaeDifference<0&&d.ci95[1]<0,JSON.stringify(d));
 assert.ok(r.candidates.holdout.L5.recentChange.n>0);
 assert.ok(r.candidates.holdout.L5.recentChange.mae<r.candidates.holdout.L20.recentChange.mae);
});
test("bias sign: a stale long window under-projects after a workload increase",()=>{
 const r=evaluate(series({players:80,games:45,shiftAt:30,shift:6,noise:1.5}));
 assert.ok(r.candidates.holdout.ALL.all.bias<0,"projection - actual is negative when workload rose");
});
test("invalid configuration is rejected",()=>{
 assert.throws(()=>evaluate(big,{split:{train:.9,validation:.2}}),/invalid split/);
 assert.throws(()=>evaluate(big,{baseline:"nope"}),/unknown baseline/);
});
test("maxAgeDays drops stale appearances and can only reduce the history a forecast sees",()=>{
 const rows=[];for(let g=0;g<6;g++)rows.push({playerId:"a",eventId:"old"+g,startAt:iso(g),value:40});
 for(let g=0;g<6;g++)rows.push({playerId:"a",eventId:"new"+g,startAt:iso(300+g),value:10});
 rows.push({playerId:"a",eventId:"t",startAt:iso(310),value:10});
 const target=o=>build(clean(rows).rows,{...DEFAULTS,...o}).scored.find(r=>r.eventId==="t");
 assert.ok(target({}).preds.ALL>10,"without an age limit the stale 40s still pull the mean up");
 assert.equal(target({maxAgeDays:60}).preds.ALL,10);
 assert.equal(target({maxAgeDays:60}).priorN,6);
});
test("sampling diagnostics expose when a long window spans many days",()=>{
 const r=evaluate(big);assert.ok(r.holdout.sampling.medianSpanOfL20Days>0);assert.ok(r.holdout.sampling.medianDaysSincePreviousAppearance>=2);
});
