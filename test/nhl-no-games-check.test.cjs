"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs");
const {noGames,easternDates,previousPacificDate}=require("../scripts/nhl-no-games-check.cjs");
const week=counts=>({gameWeek:counts.map((n,i)=>({date:new Date(Date.parse("2026-12-23T12:00:00Z")+i*86400000).toISOString().slice(0,10),numberOfGames:n,games:Array.from({length:n},()=>({}))}))});
const now=new Date("2026-12-24T01:00:00Z"),run=schedule=>noGames({now,schedule});
test("skips only when the official schedule lists no games on both Eastern dates",async()=>{
 a.deepEqual(easternDates(now),["2026-12-23","2026-12-24"]);a.deepEqual(easternDates(new Date("2027-01-01T04:30:00Z")),["2026-12-31","2027-01-01"]);
 a.equal((await run(async d=>{a.equal(d,"2026-12-23");return week([0,0,0,9,1,2,3]);})).none,true);
 a.equal((await run(async()=>week([0,4,0,9,1,2,3]))).none,false);a.equal((await run(async()=>week([4,0,0,9,1,2,3]))).none,false);
 for(const bad of [null,{},{gameWeek:[]},week([0,0])])a.equal((await run(async()=>bad)).none,false);
 const down=await run(async()=>{throw Error("nhl_schedule_unavailable");});a.equal(down.none,false);a.equal(down.status,"schedule_unavailable");
});
test("postgame grading reads the previous Pacific day only",async()=>{
 a.deepEqual(previousPacificDate(new Date("2026-12-24T17:12:52Z")),["2026-12-23"]);a.deepEqual(previousPacificDate(new Date("2027-01-01T07:30:00Z")),["2026-12-30"]);
 const grade=schedule=>noGames({now:new Date("2026-12-24T17:12:52Z"),schedule,datesOf:previousPacificDate});
 a.equal((await grade(async d=>{a.equal(d,"2026-12-23");return week([0,4,0,9,1,2,3]);})).none,true);
 a.equal((await grade(async()=>week([4,0,0,9,1,2,3]))).none,false);a.equal((await grade(async()=>{throw Error("nhl_schedule_unavailable");})).none,false);
});
for(const [file,job,command] of [["private-nhl-pregame-intel","","nhl-no-games-check.cjs >>"],["private-nhl-prospective-grading","  grade-private-only:","nhl-no-games-check.cjs yesterday >>"]])test(file+" checks the schedule first and guards every later step with it",()=>{
 const y=fs.readFileSync(".github/workflows/"+file+".yml","utf8"),s=y.slice(y.indexOf(job)),steps=s.slice(s.indexOf("    steps:")).split(/\n      - /).slice(1),i=steps.findIndex(x=>x.includes(command));
 a.ok(i>=0);a.ok(steps.length-i>4);for(const x of steps.slice(i+1))a.match(x,/if: steps\.games\.outputs\.none != '1'/);
});
