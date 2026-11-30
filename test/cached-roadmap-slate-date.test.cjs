"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{execFileSync}=require("node:child_process");
const workflow=fs.readFileSync(path.join(__dirname,"../.github/workflows/private-cached-roadmap-audit.yml"),"utf8");
test("the audit date and archive filename stay pinned across Pacific midnight",()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"audit-date-"));
 try{
  const out=path.join(tmp,"step-output");
  const pin=workflow.match(/^      - name: Pin the Pacific slate date for this run\n[\s\S]*?^        run: \|\n((?:^ {10}[^\n]*\n)+)/m)[1];
  const stdout=execFileSync("bash",["-c",`date() { command date -d "$TEST_DATE" +%F; }\n${pin}`],{env:{...process.env,TEST_DATE:"2026-11-29 23:59:25 -0800 yesterday",GITHUB_OUTPUT:out}});
  assert.equal(stdout.toString(),"");
  const slate=fs.readFileSync(out,"utf8").trim().split("=")[1];
  assert.equal(slate,"2026-11-28");
  const next=execFileSync("date",["-d","2026-11-30 00:00:10 -0800 yesterday","+%F"],{env:{...process.env,TZ:"America/Los_Angeles"}}).toString().trim();
  assert.equal(next,"2026-11-29");
  assert.equal((workflow.match(/date -d yesterday/g)||[]).length,1);
  assert.equal((workflow.match(/SLATE_DATE: \$\{\{ steps\.slate\.outputs\.day \}\}/g)||[]).length,2);
  assert.match(workflow,/audit-nfl-unresolved-appearances\.cjs "\$SLATE_DATE"/);
  assert.match(workflow,/unresolved-appearance-\$SLATE_DATE\.json/);
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
