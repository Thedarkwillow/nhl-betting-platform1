"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("fs");
const c=JSON.parse(fs.readFileSync("config/legacy-private-workflow-classification.json","utf8"));
const base=JSON.parse(fs.readFileSync("config/legacy-private-checkout-baseline.json","utf8")).workflows;
test("every remaining legacy-dependent workflow is classified and retired ones are gone",()=>{
 const remaining=c.workflows.filter(w=>w.category!=="retired_in_this_change"&&w.category!=="migrated_to_r2").map(w=>w.workflow).sort();
 a.deepEqual(remaining,[...base].sort());
 for(const w of c.workflows.filter(w=>w.category==="retired_in_this_change"))a.ok(!fs.existsSync(".github/workflows/"+w.workflow),w.workflow);
 a.equal(c.workflows.length,202);
 a.ok(c.workflows.every(w=>["retired_in_this_change","migrated_to_r2","retire","migrate_priority","consolidate_or_migrate","externally_blocked_or_retired_provider"].includes(w.category)));
});
test("workflows labelled inactive really have every legacy-referencing job gated off",()=>{
 const c2=JSON.parse(fs.readFileSync("config/legacy-private-workflow-classification.json","utf8"));
 const inactive=c2.workflows.filter(w=>w.activity==="inactive_owner_paused_jobs_gated_off");
 a.equal(inactive.length,c2.inactiveReferences.count);a.ok(inactive.length>=10);
 for(const w of inactive){
  const s=fs.readFileSync(".github/workflows/"+w.workflow,"utf8");
  a.ok(/\n    if: (\$\{\{ false \}\}|false)/.test(s),w.workflow);
 }
});
