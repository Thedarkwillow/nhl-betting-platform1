"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const p=require("../assets/model-challenger-panel.js");
test("panel renders the published evaluation, never as qualified",()=>{
 const d=require("../data/model-challenger-evaluation.json");
 const m=p.viewModel(d);a.equal(m.qualified,false);a.ok(m.overall.some(r=>r.label==="Coin flip (50%)"));
 const h=p.html(m);a.match(h,/Not qualified/);a.match(h,/0\.2500/);a.ok(!/<script/i.test(h));
 a.throws(()=>p.viewModel({...d,promotionEligible:true}));
});

test("full-context section shows weights, ablation and uncertainty, escaped",()=>{
 const m=p.viewModel({kind:"public_model_challenger_evaluation_v1",promotionEligible:false,modelApproved:false,generatedAt:"x",rows:{holdout:1,decided:2},holdoutSlates:1,holdout:{},
  fullContext:{bySport:{NBA:{status:"fitted",trainRows:500,holdoutRows:200,holdoutBrier:0.24,lambda:3,coefficients:{intercept:0.1,recentForm:0.5,"<b>":-0.2},ablation:{recentForm:{helpsBy:0.004}},uncertainty:{medianSd:0.03}},NHL:{status:"insufficient_training_rows",trainRows:40}}}});
 const h=p.html(m);
 a.match(h,/Full-context model/);a.match(h,/recentForm \+0\.50/);a.match(h,/recentForm \+0\.0040/);a.match(h,/insufficient training rows/);
 a.doesNotMatch(h,/<b>/);
});
