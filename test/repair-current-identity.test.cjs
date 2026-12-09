"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
test("repair workflow is dispatch-only, free-source, and uses the repair slot (or the manual slot when asked)",()=>{
 const y=fs.readFileSync(".github/workflows/current-identity-repair.yml","utf8"),s=fs.readFileSync("scripts/repair-current-identity.cjs","utf8");
 assert.ok(/on:\n  workflow_dispatch:\n/.test(y)&&!/schedule:|pull_request:/.test(y));
 assert.match(s,/slot="repair"/);assert.match(s,/\["repair","manual","midday"\]\.includes/);assert.match(s,/paidRequests:0/);assert.equal(typeof require("../scripts/repair-current-identity.cjs").run,"function");
});
