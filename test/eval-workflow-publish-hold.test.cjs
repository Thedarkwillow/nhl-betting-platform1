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
// Jan 1 2027 tier run 53096194536: one scored part was lost to a dropped connection while its upload was finalized,
// so nothing was published. Every scored part now retries its upload once, and the report job keeps one copy of each.
const os=require("os");const {execFileSync}=require("child_process");
for(const [f,dir,uploads] of [["challenger-v3-evaluation","challenger-artifacts",1],["challenger-v4-evaluation","challenger-artifacts",1],["tier-challenger-research","tier-artifacts",2]])test(`${f} retries a lost part upload`,()=>{
  const s=fs.readFileSync(path.join(__dirname,"..",".github","workflows",`${f}.yml`),"utf8");
  assert.equal([...s.matchAll(/- id: upload\n        continue-on-error: true\n        uses: actions\/upload-artifact@v4/g)].length,uploads);
  const names=[...s.matchAll(/if: steps\.upload\.outcome == 'failure'\n        uses: actions\/upload-artifact@v4\n        with:\n          name: (.+)-retry\n/g)].map(m=>m[1]);
  assert.equal(names.length,uploads);for(const n of names)assert.ok(s.includes(`          name: ${n}\n`),n);
  const step=s.split("\n      - name: ").find(b=>b.startsWith("Use a retried upload only"));
  const script=step.split("run: |\n")[1].split("\n").filter(l=>l.startsWith("          ")).join("\n");
  assert.ok(s.indexOf("Use a retried upload only")<s.indexOf(" merge "),"runs before the merge");
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"retry-"));
  try{
    const put=(name,body)=>{fs.mkdirSync(path.join(tmp,dir,name),{recursive:true});fs.writeFileSync(path.join(tmp,dir,name,"part.json"),body);};
    const read=()=>Object.fromEntries(fs.readdirSync(path.join(tmp,dir)).sort().map(n=>[n,fs.readFileSync(path.join(tmp,dir,n,"part.json"),"utf8")]));
    const run=()=>execFileSync("bash",["-e","-c",script],{cwd:tmp});
    put("a","a");run();assert.deepEqual(read(),{a:"a"});
    put("b-retry","b");put("a-retry","second");run();assert.deepEqual(read(),{a:"a",b:"b"});
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
