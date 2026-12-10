"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const T=require("../src/tier-challenger-evaluation.cjs");
test("tier selectors and probability bins keep estimate and confidence separate",()=>{
 a.ok(T.TIERS.goblin({platform:"PrizePicks",tier:"goblin"}));a.ok(!T.TIERS.goblin({platform:"Underdog",tier:"goblin"}));
 a.ok(T.TIERS.underdogAlternate({platform:"Underdog",tier:"native_variant"}));
 const rows=Array.from({length:40},(_,i)=>({slate:"2026-12-0"+(1+i%5),y:i%4?1:0,c:{k:0.72}}));
 const b=T.bins(rows,"k");a.equal(b.length,1);a.equal(b[0].observedHigher,0.75);a.ok(b[0].ci95[0]<0.75&&b[0].ci95[1]>0.75);
 const out=T.evaluateTiers([],[],{generatedAt:"2026-12-10T00:00:00Z",stdRows:[]});a.ok(T.validatePublic(out));a.equal(out.tiers.goblin.rows,0);
 a.deepEqual(T.RESERVES,{v1:"2026-12-08",v2:"2026-12-09",v3:"2026-12-10",v4:"2026-12-10"});
});
