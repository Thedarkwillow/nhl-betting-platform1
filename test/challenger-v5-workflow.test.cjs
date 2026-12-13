"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const wf=fs.readFileSync(path.join(__dirname,"..",".github/workflows/challenger-v5-evaluation.yml"),"utf8");
// Pacific minute-of-day for a UTC minute under PST (UTC-8) and PDT (UTC-7).
const pacific=(m,off)=>((m-off*60)%1440+1440)%1440;
const protectedMinute=m=>(m>=350&&m<460)||(m>=530&&m<640);
test("v5 evaluation has its own schedule (workflow_run chain is too deep to fire)",()=>{
  const crons=[...wf.matchAll(/cron:\s*'(\d+) (\d+) \* \* \*'/g)].map(x=>+x[2]*60+ +x[1]);
  assert.ok(crons.length>=2,"expected at least two daily crons");
  for(const m of crons)for(const off of[8,7])assert.ok(!protectedMinute(pacific(m,off)),`cron ${m} lands in a protected window (UTC-${off})`);
});
test("scheduled runs reach the report job",()=>{
  assert.match(wf,/if: github\.event_name == 'workflow_dispatch' \|\| github\.event_name == 'schedule'/);
});
test("report job keeps the protected-window skip",()=>{
  assert.match(wf,/m" -ge 350 \] && \[ "\$m" -lt 460/);
  assert.match(wf,/m" -ge 530 \] && \[ "\$m" -lt 640/);
});
