"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const p=require("../assets/model-challenger-panel.js");
test("panel renders the published evaluation, never as qualified",()=>{
 const d=require("../data/model-challenger-evaluation.json");
 const m=p.viewModel(d);a.equal(m.qualified,false);a.ok(m.overall.some(r=>r.label==="Coin flip (50%)"));
 const h=p.html(m);a.match(h,/Not qualified/);a.match(h,/0\.2500/);a.ok(!/<script/i.test(h));
 a.throws(()=>p.viewModel({...d,promotionEligible:true}));
});
