"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {parse,check}=require("../scripts/check-regression-skips.cjs");
const allow={skips:[{name:"needs archive"}]};
const R="restricted data not in public checkout: outputs/x.json";
const run=(lines,tail)=>lines.join("\n")+"\n"+tail.join("\n");
test("clean run with an allowlisted, correctly reasoned skip passes",()=>{
 const r=check(run(["ok 1 - a","ok 2 - needs archive # SKIP "+R],["# tests 2","# pass 1","# fail 0","# skipped 1"]),allow);
 assert.equal(r.ok,true);assert.equal(r.skips.length,1);
});
test("any failure fails the contract",()=>{
 const r=check(run(["ok 1 - a","not ok 2 - b"],["# tests 2","# pass 1","# fail 1","# skipped 0"]),allow);
 assert.equal(r.ok,false);assert.match(r.problems[0],/failures: 1/);
});
test("a new, unlisted skip cannot hide a regression",()=>{
 const r=check(run(["ok 1 - sneaky # SKIP "+R],["# tests 1","# pass 0","# fail 0","# skipped 1"]),allow);
 assert.equal(r.ok,false);assert.ok(r.problems.some(p=>/unlisted skip: sneaky/.test(p)));
});
test("a skip without the exact restricted-data reason is rejected",()=>{
 const r=check(run(["ok 1 - needs archive # SKIP flaky"],["# tests 1","# pass 0","# fail 0","# skipped 1"]),allow);
 assert.equal(r.ok,false);assert.ok(r.problems.some(p=>/exact restricted-data reason/.test(p)));
});
test("empty or unparsable output is never a pass",()=>{
 assert.equal(check("",allow).ok,false);
 assert.equal(parse("garbage").tests,null);
});
test("an allowlisted test that now runs is reported, not silently ignored",()=>{
 const r=check(run(["ok 1 - needs archive"],["# tests 1","# pass 1","# fail 0","# skipped 0"]),allow);
 assert.equal(r.ok,true);assert.deepEqual(r.allowlistedNoLongerSkipped,["needs archive"]);
});
