"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {run}=require("../scripts/evaluate-position-defense.cjs");
test("archives are digest-verified and the report is deterministic, retrospective and not promoted",()=>{
 const a=run(),b=run();assert.deepEqual(a,b);
 assert.equal(a.provenance.statDigestMismatch,0);assert.equal(a.provenance.positionDigestMismatch,0);
 assert.equal(a.retrospectiveOnly,true);assert.equal(a.productionPromoted,false);assert.equal(a.prospectiveProjectionsRecorded,0);
 for(const m of Object.values(a.markets))assert.ok(m.status==="insufficient_data"||/retrospective/.test(m.claim));
 const c=JSON.parse(fs.readFileSync(path.join(__dirname,"../research/position-defense-evaluation-v1/report.json"),"utf8"));
 if(a.inputsFingerprint===c.inputsFingerprint)assert.deepEqual(a,c);
});
test("a nominal single-market win must not be reported as a finding without surviving multiplicity",()=>{
 const a=run();for(const m of Object.values(a.markets))if(m.status==="evaluated"&&m.selectedMinusBaselineMae.ci95[1]<0&&!m.multiplicityAdjusted.excludesZero)assert.match(m.verdict,/does NOT survive/);
});
