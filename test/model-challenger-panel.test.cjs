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
test("panel separates the untouched prospective reserve from the inspected rolling holdout",()=>{
 const base={kind:"public_model_challenger_evaluation_v1",promotionEligible:false,modelApproved:false,generatedAt:"2026-12-09T10:00:00Z",rows:{decided:10,train:6,holdout:4},holdoutSlates:2,holdout:{},holdoutBySport:{}};
 const html=p.html(p.viewModel({...base,prospectiveReserve:{opensFrom:"2026-12-08",untouched:true,status:"awaiting_first_graded_reserve_slate",rows:{holdout:0},holdoutSlates:0,holdout:{}}}));
 a.match(html,/Untouched prospective reserve \(from 2026-12-08\)/);a.match(html,/already inspected: development evidence/);
 const demoted=p.html(p.viewModel({...base,prospectiveReserve:{opensFrom:"2026-12-08",untouched:false,status:"x",rows:{holdout:0},holdoutSlates:0,holdout:{}}}));
 a.match(demoted,/development evidence only/);
});
