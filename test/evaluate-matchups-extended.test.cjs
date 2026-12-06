"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {run}=require("../scripts/evaluate-matchups-extended.cjs");
test("archives verified, deterministic, retrospective; nominal wins are never reported as findings without multiplicity survival",()=>{
 const a=run(),b=run();assert.deepEqual(a,b);assert.equal(a.provenance.nhl.digestMismatch,0);assert.equal(a.productionPromoted,false);assert.equal(a.prospectiveProjectionsRecorded,0);
 for(const grp of Object.values(a.results))for(const m of Object.values(grp)){if(m.status!=="evaluated")continue;
  if(m.selectedMinusBaselineMae.ci95[1]<0&&!m.multiplicityAdjusted.excludesZero)assert.match(m.verdict,/does NOT survive/);}
 const c=JSON.parse(fs.readFileSync(path.join(__dirname,"../research/matchup-extended-evaluation-v1/report.json"),"utf8"));if(a.inputsFingerprint===c.inputsFingerprint)assert.deepEqual(a,c);
});
