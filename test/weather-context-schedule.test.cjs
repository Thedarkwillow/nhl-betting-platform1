"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
test("weather-context schedule is daylight-saving aware, outside 05:00-10:59 Pacific except the 05:50 target, and has a catch-up",()=>{
 const y=fs.readFileSync(".github/workflows/morning-nfl-upcoming-context.yml","utf8");
 const sched=y.slice(y.indexOf("  schedule:"),y.indexOf("permissions:"));
 const entries=[...sched.matchAll(/- cron: '(\d+) (\d+) \* \* \*'\n\s+timezone: (\S+)/g)];
 assert.equal(entries.length,2);
 for(const e of entries)assert.equal(e[3],"America/Los_Angeles");
 assert.deepEqual(entries.map(e=>e[2]+":"+e[1]),["4:50","5:50"]);
 assert.ok(!/cron: '\d+ \d+ \* \* \*'\n(?!\s+timezone)/.test(sched),"every cron must name a timezone");
});
