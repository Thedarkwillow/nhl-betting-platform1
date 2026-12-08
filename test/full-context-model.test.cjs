"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {applyFullContext,fitLogistic}=require("../src/full-context-model.cjs");
function synth(n,seed=7){
 let s=seed;const rnd=()=>{s=(s*1103515245+12345)%2147483648;return s/2147483648;};
 const rows=[];
 for(let i=0;i<n;i++){
  // True log-odds = 0.8*a + 0.6*b; c is pure noise; b is missing for a third of rows.
  const a=(rnd()-0.5)*4,b=(rnd()-0.5)*4,c=(rnd()-0.5)*4,z=0.8*a+0.6*b,y=rnd()<1/(1+Math.exp(-z))?1:0;
  const missB=rnd()<0.33,sig=x=>1/(1+Math.exp(-x));
  rows.push({sport:"NBA",market:i%2?"points":"rebounds",slate:"2026-11-"+String(1+Math.floor(i/(n/20))).padStart(2,"0"),y,
   c:{champion:sig(a*0.5),recentForm:sig(a),matchupAdjusted:missB?NaN:sig(b),restAdjusted:sig(c),priorGames:20}});
 }
 return rows;
}
test("logistic fit recovers a known coefficient",()=>{
 const X=[],y=[];for(let i=0;i<4000;i++){const x=(i%200)/50-2;X.push([1,x]);y.push(((i*7919)%1000)/1000<1/(1+Math.exp(-(0.3+1.2*x)))?1:0);}
 const w=fitLogistic(X,y,0.001);assert.ok(Math.abs(w[1]-1.2)<0.15,String(w[1]));
});
test("full-context model learns joint weights, beats each component, and ablation credits informative groups",()=>{
 const rows=synth(3000),train=rows.filter(r=>r.slate<"2026-11-13"),holdout=rows.filter(r=>r.slate>="2026-11-13");
 const out=applyFullContext(rows,train,holdout,{bootstrapReps:8});
 const s=out.bySport.NBA;assert.equal(s.status,"fitted");
 const br=m=>holdout.filter(r=>Number.isFinite(r.c[m])).reduce((t,r)=>t+(r.c[m]-r.y)**2,0)/holdout.filter(r=>Number.isFinite(r.c[m])).length;
 assert.ok(br("fullContext")<br("recentForm"),"beats best single component");
 // recentForm duplicates the current-model component, so removing it alone costs almost nothing (no double credit).
 assert.ok(Math.abs(s.ablation.recentForm.helpsBy)<0.004,"redundant component not double counted");
 assert.ok(s.ablation.opponentDefense.helpsBy>0.002,"opponent defense helps");
 assert.ok(Math.abs(s.ablation.rest.helpsBy)<0.003,"noise adds nothing");
 assert.ok(s.uncertainty.rows>0&&s.uncertainty.medianSd>0);
 assert.ok(train.every(r=>Number.isFinite(r.c.fullContext))&&holdout.every(r=>Number.isFinite(r.c.fullContext)));
});
test("too few training rows produces no model",()=>{
 const rows=synth(100);const out=applyFullContext(rows,rows.slice(0,50),rows.slice(50),{bootstrapReps:2});
 assert.equal(out.bySport.NBA.status,"insufficient_training_rows");assert.ok(rows.every(r=>r.c.fullContext===undefined));
});
