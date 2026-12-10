"use strict";
const assert=require("node:assert/strict"),test=require("node:test"),
 fs=require("node:fs"),path=require("node:path");
const {validate:validateRaw}=require("../scripts/validate-master-roadmap.cjs");
const doc=n=>fs.readFileSync(path.join(__dirname,"../docs",n),"utf8");
const evidence=doc("ROADMAP_COMPLETION_EVIDENCE.md"),policy=doc("ROADMAP_HISTORY_2026-12-10.md"),retired=doc("ROADMAP_RETIRED_TASKS.md");
const validate=(s,p=policy)=>validateRaw(s,evidence,p,retired);
const original=fs.readFileSync(path.join(__dirname,"../docs/MASTER_BETTING_PLATFORM_ROADMAP.md"),"utf8");
test("real roadmap has distinct tasks, evidence and MLB last",()=>{
 const x=validate(original);
 assert.deepEqual(x.errors,[]);
 assert.ok(x.tasks>=140);
 assert.ok(x.checked>=13);
 assert.equal(x.completionLogEntries,x.checked);
 assert.equal(x.pending,x.tasks-x.checked);
});
test("checking a task without evidence is rejected",()=>{
 const x=validate(original.replace("- [ ] **[SHARP-01]**","- [x] **[SHARP-01]**"));
 assert.ok(x.errors.some(s=>s.includes("SHARP-01 requires completion log")));
});
test("duplicate task ID rejected",()=>{
 const x=validate(original.replace("**[SHARP-02]**","**[SHARP-01]**"));
 assert.ok(x.errors.some(s=>s.includes("Duplicate task ID SHARP-01")));
});
test("rollout priority cannot move MLB forward",()=>{
 const x=validate(original,policy.replace("2. **NFL SECOND","2. **MLB SECOND"));
 assert.ok(x.errors.some(s=>s.includes("MLB LAST")));
});

test("historical task cannot disappear silently",()=>{const x=validate(original.split("\n").filter(l=>!l.includes("**[SHARP-01]**")).join("\n"));assert.ok(x.errors.includes("Historical task missing SHARP-01"));});
