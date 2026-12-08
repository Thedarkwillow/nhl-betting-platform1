"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const c=require("../scripts/daily-improvement-cycle.cjs");
test("cycle composes current published reports into prioritized read-only actions",()=>{
 const out=c.compose({grades:require("../data/paper-grade-performance.json"),challengers:require("../data/model-challenger-evaluation.json"),
  multisport:require("../data/multisport-board-model-research.json"),esports:null},{generatedAt:"2026-12-08T15:00:00Z"});
 a.equal(c.validatePublic(out),true);a.equal(out.modelApproved,false);
 a.ok(out.grading.cohorts.length>=1&&out.grading.cumulative.rows>0);
 a.ok(out.actions.length>0);a.ok(out.actions.every((x,i,arr)=>i===0||arr[i-1].priority<=x.priority));
 a.match(out.rule,/never|No model/);
});
test("reserve demotion and zero identity matches are top-priority actions",()=>{
 const out=c.compose({grades:null,challengers:{prospectiveReserve:{opensFrom:"2026-12-08",untouched:false,status:"x",holdoutSlates:0,rows:{holdout:0}},fullContextDistribution:{calibration:{status:"insufficient_calibration_rows",rows:228,slates:2},ablation:{rest:{rows:10,helpsBy:-0.001},venue:{rows:10,helpsBy:0.002}}}},
  multisport:{coverage:[{platform:"PrizePicks",sport:"NFL",status:"research_evaluated"}],results:[{platform:"PrizePicks",sport:"NFL",byTier:{standard:{eligible:191,matched:0}}}]}},{generatedAt:"2026-12-08T15:00:00Z"});
 a.ok(out.actions.filter(x=>x.priority===1).some(x=>/new reserve/.test(x.text)));
 a.ok(out.actions.some(x=>x.area==="identity"&&/0 of 191/.test(x.text)));
 a.ok(out.actions.some(x=>x.area==="calibration"&&/228 rows over 2 days/.test(x.text)));
 a.deepEqual(out.features.hurting.map(g=>g.group),["rest"]);a.deepEqual(out.features.helping.map(g=>g.group),["venue"]);
});
