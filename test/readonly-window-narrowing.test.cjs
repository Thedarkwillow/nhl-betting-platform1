"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs");
// Read-only R2 backup and zero-credit replay make no provider requests; they only avoid capture and late-recovery minutes.
const gate=/\[\[ \( "\$h" > 0549 && "\$h" < 0741 \) \|\| \( "\$h" > 0849 && "\$h" < 1041 \) \]\]/;
for(const f of ["bdl-private-backup","odds-dfs-identity-replay"])test(f+" gate is minute-aware",()=>{
 const y=fs.readFileSync(".github/workflows/"+f+".yml","utf8");
 assert.match(y,gate);assert.match(y,/date \+%H%M/);assert.doesNotMatch(y,/\^\(05\|06\|07\|08\|09\|10\)\$/);
});
test("provider-collecting workflows keep the full protected window",()=>{
 for(const f of ["bdl-history-archive","nhl-special-teams-collection","nba-official-boxscores"])
  assert.match(fs.readFileSync(".github/workflows/"+f+".yml","utf8"),/\^\(05\|06\|07\|08\|09\|10\)\$/);
});
test("gate semantics",()=>{const p=h=>(h>"0549"&&h<"0741")||(h>"0849"&&h<"1041");
 for(const h of["0550","0600","0740","0900","1040"])assert.ok(p(h),h);
 for(const h of["0500","0549","0741","0800","0849","1041","1100","1900"])assert.ok(!p(h),h);});
