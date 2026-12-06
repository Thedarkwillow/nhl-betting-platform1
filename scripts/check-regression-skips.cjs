"use strict";
// Reads a TAP report from `node --test` and enforces the regression contract:
//  - zero failures, a non-empty run;
//  - every skipped test is named in config/regression-skip-allowlist.json (so a new skip cannot hide a regression);
//  - every skip carries the exact restricted-data reason, never a silent pass.
// Pure/offline: no network, no provider access.
const fs=require("node:fs"),path=require("node:path");
function parse(tap){
 const skips=[],fails=[];let tests=null,pass=null,fail=null,skipped=null;
 for(const line of tap.split(/\r?\n/)){
  let m;
  if((m=line.match(/^ok \d+ - (.*?) # SKIP(?: (.*))?$/i)))skips.push({name:m[1],reason:m[2]||""});
  else if((m=line.match(/^not ok \d+ - (.*)$/)))fails.push(m[1]);
  else if((m=line.match(/^# (tests|pass|fail|skipped) (\d+)$/))){const n=Number(m[2]);if(m[1]==="tests")tests=n;if(m[1]==="pass")pass=n;if(m[1]==="fail")fail=n;if(m[1]==="skipped")skipped=n;}
 }
 return {tests,pass,fail,skipped,skips,fails};
}
function check(tap,allow){
 const r=parse(tap),problems=[],allowed=new Map((allow.skips||[]).map(x=>[x.name,x]));
 if(!(r.tests>0))problems.push("empty or unparsable run");
 if(r.fail!==0)problems.push("failures: "+r.fail+" ("+r.fails.slice(0,5).join("; ")+")");
 if(r.skipped!==r.skips.length)problems.push("skip count "+r.skipped+" does not match "+r.skips.length+" reported skip lines");
 for(const s of r.skips){
  if(!allowed.has(s.name))problems.push("unlisted skip: "+s.name);
  if(!/^restricted data not in public checkout: \S/.test(s.reason))problems.push("skip without exact restricted-data reason: "+s.name);
 }
 const stale=[...allowed.keys()].filter(n=>!r.skips.some(s=>s.name===n));
 return {...r,problems,allowlistedNoLongerSkipped:stale,ok:problems.length===0};
}
function main(argv){
 const tapPath=argv[2];if(!tapPath)throw Error("usage: check-regression-skips.cjs <report.tap>");
 const allow=JSON.parse(fs.readFileSync(path.join(__dirname,"../config/regression-skip-allowlist.json"),"utf8"));
 const r=check(fs.readFileSync(tapPath,"utf8"),allow);
 console.log(JSON.stringify({tests:r.tests,pass:r.pass,fail:r.fail,skipped:r.skipped,allowlistedNoLongerSkipped:r.allowlistedNoLongerSkipped,problems:r.problems}));
 if(!r.ok)process.exitCode=1;
 return r;
}
if(require.main===module)main(process.argv);
module.exports={parse,check};
