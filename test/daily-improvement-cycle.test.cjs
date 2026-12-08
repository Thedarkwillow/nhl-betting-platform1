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
test("workflow failures, stale live reports and challenger v2 become actions",()=>{
 const now="2026-12-08T18:00:00Z";
 const out=c.compose({grades:null,challengers:null,multisport:null,esports:null,
  challengerV2:{development:{rows:{pairedScored:500},v2VsFrozen:{brierDiff:-0.002,ci95:[-0.004,0.001]}},reserve:{opensFrom:"2026-12-09",status:"awaiting_first_graded_reserve_slate",untouched:true,holdoutSlates:0,rows:{pairedScored:0}}},
  workflows:[{name:"Collector A",status:"completed",conclusion:"failure",created_at:"2026-12-08T17:00:00Z"},{name:"Collector A",status:"completed",conclusion:"success",created_at:"2026-12-08T10:00:00Z"},
   {name:"Collector B",status:"completed",conclusion:"failure",created_at:"2026-12-08T09:00:00Z"},{name:"Collector B",status:"completed",conclusion:"success",created_at:"2026-12-08T16:00:00Z"},
   {name:"Publisher",status:"completed",conclusion:"cancelled",created_at:"2026-12-08T16:00:00Z"}],
  freshness:{"multisport-board-model-research.json":"2026-12-08T17:00:00Z","paper-grade-performance.json":"2026-12-06T00:00:00Z"}},{generatedAt:now});
 a.equal(c.validatePublic(out),true);
 a.deepEqual(out.workflows.failing.map(f=>[f.workflow,f.lastConclusion]),[["Collector A","failure"],["Collector B","success"]]);
 a.ok(out.actions.some(x=>x.priority===1&&/Collector A.*latest run failed/.test(x.text)));
 a.ok(out.actions.some(x=>x.priority===3&&/Collector B.*recovered/.test(x.text)));
 const stale=out.freshness.stale.map(x=>x.file);
 a.ok(stale.includes("paper-grade-performance.json")&&stale.includes("challenger-v2-evaluation.json"));a.ok(!stale.includes("multisport-board-model-research.json"));
 a.equal(out.challengerV2.development.brierDiffVsFrozen,-0.002);a.equal(out.challengerV2.reserve.opensFrom,"2026-12-09");
});
