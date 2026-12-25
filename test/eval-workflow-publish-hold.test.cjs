"use strict";
// Every challenger evaluation report publishes by pushing to main. Long runs (or crons GitHub fires
// hours late) can finish inside a protected capture window, so each report must skip when it starts
// inside a window and hold the publish push until any window it finishes in has ended, with enough
// timeout headroom for the longest hold (05:50-07:40 = 111 minutes).
const test=require("node:test");const assert=require("node:assert/strict");const fs=require("fs");const path=require("path");
const files=["model-challenger-evaluation","challenger-v2-evaluation","challenger-v3-evaluation","challenger-v4-evaluation","challenger-v5-evaluation","tier-challenger-research"];
for(const f of files)test(`${f} report skips windows and holds publish`,()=>{
  const s=fs.readFileSync(path.join(__dirname,"..",".github","workflows",`${f}.yml`),"utf8");
  const report=s.slice(s.indexOf("\n  report:"));assert.ok(report.length>20,"report job present");
  const steps=[...report.matchAll(/\n      - name: ([^\n]+)/g)].map(m=>m[1]);
  const skip=steps.indexOf("Skip protected capture hours (05-10 PT)"),hold=steps.indexOf("Hold the publish push until any protected capture window has ended"),pub=steps.indexOf("Validate and publish only the approved derived report");
  assert.ok(skip>=0&&hold>skip&&pub===hold+1,`step order in ${f}: ${steps.join(" | ")}`);
  const guarded=report.split("\n      - name: ").slice(1).filter(b=>!b.startsWith("Skip protected")&&!b.startsWith("PDF text tool"));
  for(const b of guarded)assert.match(b,/if: steps\.window\.outputs\.skip != '1'/,`unguarded step: ${b.split("\n")[0]}`);
  assert.match(report,/-ge 350 \] && \[ "\$m" -lt 460 \]; then end=460; elif \[ "\$m" -ge 530 \] && \[ "\$m" -lt 640 \]; then end=640/);
  const t=Number((report.match(/timeout-minutes: (\d+)/)||[])[1]);assert.ok(t>=180&&t<=360,`${f} report timeout ${t}`);
  // Scoring and the hold share one budget here: on Dec 24 a 110-minute score plus an 89-minute hold passed a 180-minute limit.
  if(!/\n  (?:part|worker|prepare):/.test(s))assert.ok(t>=300,`${f} scores inside its report job, so ${t} minutes is too short for a hold`);
});
