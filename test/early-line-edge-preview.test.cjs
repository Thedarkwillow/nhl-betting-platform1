"use strict";
const {test}=require("node:test"),assert=require("node:assert");
const {clustered,pick,card,report}=require("../scripts/preview/early-line-edge.cjs");
const row=x=>({id:"a",platform:"Underdog",sport:"NHL",tier:"standard",market:"assists",player:"p1",game:"g1",slate:"2026-12-20",line:0.5,close:0.5,moved:false,
 result:"lower",closeResult:"lower",p:{v1:0.3},sides:{higher:1,lower:1},...x});
test("priced Underdog lines stay out of Standard and their payout is counted",()=>{
 const r=report([row({}),row({id:"b",tier:"native_variant",sides:{higher:1.4,lower:0.6}})],{split:"2026-12-22"});
 assert.deepEqual(Object.keys(r),["Underdog|all|standard","Underdog|NHL|native_variant","Underdog|NHL|standard"]);
 assert.equal(r["Underdog|NHL|standard"].all.v1.all.hit.n,1);
 assert.equal(r["Underdog|NHL|native_variant"].all.v1.all.hit.mean,1);
 assert.equal(r["Underdog|NHL|native_variant"].all.v1.all.payoutAdjusted,0.6);
});
test("a lean on a side that was not offered is not a pick",()=>{
 assert.equal(pick(row({sides:{higher:1}}),"v1"),null);
 assert.equal(pick(row({result:"push"}),"v1"),null);
 assert.equal(pick(row({p:{v1:0.5}}),"v1"),null);
 assert.equal(pick(row({}),"v1").hit,1);
});
test("a card takes the strongest five per slate, one per game and player, whatever the outcome",()=>{
 const xs=Array.from({length:8},(_,i)=>pick(row({id:"r"+i,game:"g"+i,player:"p"+i,p:{v1:0.1+i*0.02},result:i%2?"higher":"lower"}),"v1"));
 const dup=pick(row({id:"z",game:"g0",player:"other",p:{v1:0.05}}),"v1");
 assert.deepEqual(card(xs).map(x=>x.id),["r0","r1","r2","r3","r4"]);
 assert.deepEqual(card([...xs,dup]).map(x=>x.id),["z","r1","r2","r3","r4"]);
});
test("intervals resample whole slates and need two of them",()=>{
 assert.equal(clustered([row({})],()=>1).ci95,null);
 const c=clustered([...Array(50).fill({slate:"a"}),...Array(50).fill({slate:"b"})],r=>r.slate==="a"?1:0);
 assert.equal(c.mean,0.5);assert.deepEqual(c.ci95,[0,1]);
});
