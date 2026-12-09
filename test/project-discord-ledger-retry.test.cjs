"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {gitRetry}=require("../scripts/send-project-discord-alerts.cjs");
test("ledger git steps retry, then stop with a classified reason",()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path");const dir=fs.mkdtempSync(path.join(os.tmpdir(),"g-"));
 require("node:child_process").execFileSync("git",["init","-q",dir]);
 let slept=0;a.match(gitRetry(dir,["rev-parse","--git-dir"],{},{sleep:()=>slept++}),/\.git/);a.equal(slept,0);
 a.throws(()=>gitRetry(dir,["fetch","nowhere"],{},{sleep:()=>slept++}),e=>e.code==="ledger_git_failed"&&e.step==="fetch");a.equal(slept,2);
});
