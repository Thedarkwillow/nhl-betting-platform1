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

test("NFL play-by-play date discovery preserves exact read keys across repeated clocks and Pacific DST",async()=>{
 const P=require("../scripts/v5-nfl-pbp-archive.cjs");
 const clocks=["2026-03-08T09:59:59Z","2026-03-08T10:00:00Z","2026-03-09T07:00:00Z","2026-11-01T08:59:59Z","2026-11-01T09:00:00Z","2026-12-21T20:00:00Z"];
 const rows=Array.from({length:10000},(_,i)=>({sport:"NFL",asOf:clocks[i%clocks.length]}));
 rows.push({sport:"NBA",asOf:"2026-01-01T00:00:00Z"},{sport:"NFL",asOf:"invalid"},{sport:"NFL"},{sport:"NHL",asOf:"2025-01-01T00:00:00Z"});
 const date=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
 // The old exact date expansion over unique clocks yields identical keys
 // to the original row-by-row expansion, including elapsed days over DST.
 const expected=new Set();for(const at of clocks)for(let i=0;i<=7;i++)expected.add(date(Date.parse(at)-i*86400000));
 const keys=[];const projected=require("../scripts/evaluate-challenger-v5.cjs").distinctNflArchiveClocks(rows);
 assert.equal(projected.length,clocks.length);
 const r=await P.load({read:async k=>{keys.push(k);return null;}},projected);
 assert.deepEqual(keys,[...expected].sort().reverse().map(d=>"morning/v5-nfl-pbp-v1/"+d+"/receipt.json"));
 assert.deepEqual(r.diagnostics,{targetDates:expected.size,packets:0,unreadable:0,bytes:0,budgetLimited:false});
 assert.deepEqual(r.forOffer(rows[0]),{});
});
