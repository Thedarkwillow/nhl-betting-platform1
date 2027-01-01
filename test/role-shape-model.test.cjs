"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const M=require("../src/role-shape-model.cjs"),E=require("../scripts/evaluate-role-shape-model.cjs");
test("role filter is NFL only and uses the last-10 average",()=>{
 assert.equal(M.holdsRole("NFL","passing_yards",{m10:0}),false);assert.equal(M.holdsRole("NFL","passing_yards",{m10:210}),true);
 assert.equal(M.holdsRole("NBA","points",{m10:0}),true);
});
test("shape follows observed outcomes, not a symmetric curve, and leaves pushes out",()=>{
 // Average 20, but 70% of games finish below it.
 const rows=Array.from({length:1000},(_,i)=>({f:{x:20},y:i%10<7?10:43})),model={w:[0,1],names:["x"],intercept:false};
 const p=M.shape(rows,model);assert.ok(Math.abs(p(20,19.5)-0.3)<0.01);assert.ok(Math.abs(p(20,10)-0.99)<0.01);
});
test("anchor abstains without evidence, shrinks a useless signal and keeps a real one",()=>{
 const rows=(n,hit)=>Array.from({length:n},(_,i)=>({slate:"s"+i%5,p:i%2?0.7:0.3,y:(i%100<hit)===(i%2===1)?1:0}));
 assert.deepEqual(M.anchorFit(rows(100,70)),{b:0,rows:100,status:"insufficient_evidence"});
 const none=M.anchorFit(rows(2000,50)),real=M.anchorFit(rows(2000,70));
 assert.ok(none.b<0.05);assert.ok(real.b>0.85&&real.b<=1);assert.equal(M.anchor({b:0},0.9),0.5);
 assert.equal(M.anchorFit(rows(2000,20)).b,0,"never flips the model's side");
});
test("one row per prop and line at its earliest clock; conflicts are dropped",()=>{
 const r={platform:"PrizePicks",sport:"NFL",eventId:"e",playerId:"p",market:"receptions",line:3.5,y:1};
 const a={...r,asOf:"2026-12-13T14:00:00Z"},b={...r,asOf:"2026-12-13T17:00:00Z"};
 assert.deepEqual(E.unique([b,a]),[a]);assert.deepEqual(E.unique([a,{...b,y:0}]),[]);
});
