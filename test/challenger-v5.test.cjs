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
test("a layer weight must also help on later fitting slates",()=>{
 const make=(good)=>Array.from({length:240},(_,i)=>{const y=i%2,late=i>=120;return {y,slate:late?"2026-12-20":"2026-12-19",c:{[v5.MODELS.v4]:0.5,q:(late?good:true)===(y===1)?0.7:0.3}};});
 const ok=v5.confirmedWeight(make(true),r=>r.c.q,100);a.equal(ok.status,"confirmed_development_weight");a.ok(ok.w>0);
 const bad=v5.confirmedWeight(make(false),r=>r.c.q,100);a.equal(bad.status,"no_independent_improvement");a.equal(bad.w,0);a.ok(bad.check.candidate>0&&bad.check.brierDiff>0);
 a.equal(v5.confirmedWeight(make(true).slice(0,130),r=>r.c.q,100).status,"insufficient_independent_sample");
});
test("a live offer takes the Underdog price of its exact line and slot, never a later one",()=>{
 const o={sport:"NBA",market:"points",eventId:"e",playerId:"p",line:20.5,slot:"06",asOf:"2026-12-20T14:00:00Z"},ud=(asOf,line=20.5)=>({...o,line,asOf,platform:"Underdog",nativeOffer:{selections:[{side:"higher",payoutMultiplier:0.8},{side:"lower",payoutMultiplier:1.2}]}});
 a.ok(Math.abs(v5.underdogPrices([ud("2026-12-20T14:05:00Z")])(o)-0.6)<1e-9);
 a.equal(v5.underdogPrices([ud("2026-12-20T14:45:00Z")])(o),null);a.equal(v5.underdogPrices([ud("2026-12-20T14:05:00Z",21.5)])(o),null);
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
