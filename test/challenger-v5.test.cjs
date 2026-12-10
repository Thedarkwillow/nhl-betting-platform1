"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const v5=require("../src/challenger-v5-evaluation.cjs");
test("V5 keeps every V4 feature by calling frozen V4, and V4 is unchanged",()=>{
 const p=v5.parity();a.ok(p.usesFrozenApplyV4);a.ok(p.v4ModelNames>=40);
 a.equal(require("../scripts/evaluate-challenger-v4.cjs").revision(),v5.V4_REVISION);
 a.equal(JSON.parse(require("node:fs").readFileSync("config/challenger-v4-reserve.json","utf8")).frozenRevision,v5.V4_REVISION);
});
test("a layer gets weight 0 until its fitting sample is large enough; learns a real signal when it is",()=>{
 const rows=[];for(let i=0;i<200;i++){const y=i%2;rows.push({y,c:{[v5.MODELS.v4]:0.5,q:y?0.8:0.2}});}
 a.equal(v5.fitWeight(rows.slice(0,50),r=>r.c.q,100).w,0);
 const f=v5.fitWeight(rows,r=>r.c.q,100);a.equal(f.status,"fitted");a.ok(f.w>=0.9);
 const noise=rows.map((r,i)=>({...r,c:{...r.c,q:i%4<2?0.8:0.2}}));a.ok(v5.fitWeight(noise,r=>r.c.q,100).w<=0.1);
});
test("Underdog implied probability from two-sided variant multipliers only",()=>{
 a.ok(Math.abs(v5.implied({platform:"Underdog",nativeOffer:{selections:[{side:"higher",payoutMultiplier:0.8},{side:"lower",payoutMultiplier:1.2}]}})-0.6)<1e-9);
 a.equal(v5.implied({platform:"PrizePicks"}),null);
});
test("public report contract",()=>{
 const out=v5.evaluateV5([],[],{generatedAt:"2026-12-10T00:00:00Z",reserve:{opensFrom:null}});
 a.ok(v5.validatePublic(out));a.equal(out.development,null);a.equal(out.reserve.status,"not_open_in_development");
});
test("V5 file set includes the injury layers and V4 stays frozen",()=>{
 a.ok(v5.V5_FILES.includes("src/v5-injury-layers.cjs"));a.equal(require("../scripts/evaluate-challenger-v4.cjs").revision(),"62d35e5e7dc4b7cc");
});
