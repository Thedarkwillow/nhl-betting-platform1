"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const {run,latestWeather}=require("../scripts/morning-nfl-upcoming-context.cjs");
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
function fake(){const m=new Map();return {m,async putIfAbsent(k,b){if(!m.has(k))m.set(k,Buffer.from(b));},async read(k,o){return m.has(k)?m.get(k):o?.missingOk?null:(()=>{throw Error("missing "+k)})();}};}
const AT="2026-12-06T13:00:00.000Z",START="2026-12-07T01:20:00.000Z";
const w=(over={})=>({gameId:"2026_14_BUF_NE",eventStartsAt:START,team:"NE",opponent:"BUF",roofExposure:"outdoor",isForecast:true,venueVerified:true,forecastDigest:"a".repeat(64),
 issuedAt:"2026-12-06T10:00:00Z",observedAt:"2026-12-06T12:00:00Z",hourStart:"2026-12-07T01:00:00Z",hourEnd:"2026-12-07T02:00:00Z",windMinMph:16,windMaxMph:24,temperatureF:30,precipitationProbabilityPct:60,precipitationType:"wintry",...over});
async function seed(a,rows){const base="morning/nfl-kickoff-weather-paper-v1/2026-12-06",p=Buffer.from(JSON.stringify({kind:"restricted_nfl_kickoff_weather_v1",observedAt:"2026-12-06T12:00:00.000Z",scheduleDigest:"b".repeat(64),rows})+"\n"),h=sha(p);
 await a.putIfAbsent(base+"/"+h+".json",p);await a.putIfAbsent(base+"/receipt.json",Buffer.from(JSON.stringify({kind:"nfl_kickoff_weather_receipt_v1",readbackAt:"2026-12-06T12:05:00.000Z",hash:h})+"\n"));return h;}
const T0=Date.parse("2026-09-10T00:00:00Z"),D=864e5;
function hist(){const rows=[],t=Array.from({length:16},(_,i)=>"T"+i);for(let wk=0;wk<13;wk++)for(let g=0;g<8;g++){const h=t[(g*2+wk)%16],aw=t[(g*2+1+wk)%16],s=new Date(T0+wk*7*D+g*36e5).toISOString();
 for(const [tm,o] of [[h,aw],[aw,h]])for(let p=0;p<2;p++)rows.push({playerId:tm+p,team:tm,opponent:o,position:"RB",gameId:"G"+wk+g,startAt:s,stats:{rushing_yards:50,carries:12,receiving_yards:9,receptions:2,targets:3,passing_yards:0}});}return rows;}
const games=[{gameId:"2026_14_BUF_NE",startAt:START,home:"NE",away:"BUF",completedScoreObserved:false},{gameId:"2026_14_X_Y",startAt:"2026-12-07T18:00:00Z",home:"T1",away:"T2",completedScoreObserved:false}];
test("verified restricted weather becomes descriptive flags in an immutable restricted readback; no adjustment, counts-only result",async()=>{
 const a=fake();await seed(a,[w()]);
 const r=await run({archive:a,at:AT,games,history:hist()});
 assert.equal(r.status,"upcoming_context_readback_verified");assert.equal(r.weatherVerifiedGames,1);assert.equal(r.gamesWithoutVerifiedForecast,1);assert.equal(r.paidRequests,0);assert.equal(r.marketsValidated,0);
 assert.ok(!JSON.stringify(r).includes("windMph"));
 const stored=[...a.m.entries()].find(([k])=>k.startsWith("morning/nfl-upcoming-context-shadow-v1/"));assert.ok(stored);
 const ctx=JSON.parse(stored[1]);assert.equal(ctx.weatherDescriptiveOnly,true);assert.equal(ctx.projectionsChanged,false);
 const g=ctx.games.find(x=>x.gameId==="2026_14_BUF_NE");assert.deepEqual(g.weather.flags,["wind20Plus","wintry","freezing"].filter(f=>g.weather.flags.includes(f)));assert.ok(g.weather.flags.includes("wintry"));assert.ok(!("adjustment" in g.weather));
});
test("an invalid or unverified weather packet is rejected, never silently used",async()=>{
 const a=fake();await seed(a,[w({venueVerified:false})]);
 await assert.rejects(run({archive:a,at:AT,games,history:hist()}),/invalid_weather_packet/);
});
test("no packets: context still produced with explicit no_verified_forecast",async()=>{
 const r=await run({archive:fake(),at:AT,games,history:hist()});assert.equal(r.weatherVerifiedGames,0);assert.equal(r.gamesWithoutVerifiedForecast,2);
});
test("rerunning with identical inputs is an idempotent verified replay; newest forecast wins per game",async()=>{
 const a=fake();await seed(a,[w()]);const x=await run({archive:a,at:AT,games,history:hist()}),y=await run({archive:a,at:AT,games,history:hist()});assert.equal(x.sha256,y.sha256);
 const m=latestWeather([{hash:"h1",rows:[w({issuedAt:"2026-12-06T08:00:00Z",windMinMph:1,windMaxMph:2})]},{hash:"h2",rows:[w()]}]);assert.equal(m.get("2026_14_BUF_NE").packet,"h2");
});
test("scheduled mode skips explicitly when the upstream weather receipt is missing or stale; nothing is written",async()=>{
 const a=fake();let r=await run({archive:a,at:AT,games,history:hist(),requireFresh:true});
 assert.equal(r.status,"skipped_upstream_weather_receipt_missing");assert.equal(r.written,false);assert.equal([...a.m.keys()].filter(k=>k.includes("upcoming-context")).length,0);
 await seed(a,[w()]);r=await run({archive:a,at:"2026-12-06T20:00:00.000Z",games,history:hist(),requireFresh:true});
 assert.equal(r.status,"skipped_upstream_weather_receipt_stale");assert.ok(r.weatherEvidence.ageHours>6);
});
test("scheduled mode processes fresh evidence once; an identical rerun is reported, not duplicated",async()=>{
 const a=fake();await seed(a,[w()]);const x=await run({archive:a,at:AT,games,history:hist(),requireFresh:true});
 assert.equal(x.status,"upcoming_context_readback_verified");assert.equal(x.weatherEvidence.state,"fresh");
 const before=[...a.m.keys()].length,y=await run({archive:a,at:"2026-12-06T13:20:00.000Z",games,history:hist(),requireFresh:true});
 assert.equal(y.status,"already_processed_identical_inputs");assert.equal([...a.m.keys()].length,before);
});

test("changed exact kickoff or home/away must not inherit a prior weather forecast",async()=>{
 const a=fake();await seed(a,[w()]);
 for(const changed of [
  {...games[0],startAt:"2026-12-07T01:30:00.000Z"},
  {...games[0],home:"BUF",away:"NE"}
 ]){
  const r=await run({archive:a,at:AT,games:[changed],history:hist()});
  assert.equal(r.weatherVerifiedGames,0);
 }
});
test("a recent packet for a different game does not refresh an old matching forecast",async()=>{
 const a=fake();
 const old=w({issuedAt:"2026-12-05T10:00:00Z",observedAt:"2026-12-05T12:00:00Z"});
 const base="morning/nfl-kickoff-weather-paper-v1/2026-12-05",p=Buffer.from(JSON.stringify({kind:"restricted_nfl_kickoff_weather_v1",observedAt:"2026-12-05T12:00:00.000Z",scheduleDigest:"b".repeat(64),rows:[old]})+"\n"),h=sha(p);
 await a.putIfAbsent(base+"/"+h+".json",p);await a.putIfAbsent(base+"/receipt.json",Buffer.from(JSON.stringify({kind:"nfl_kickoff_weather_receipt_v1",readbackAt:"2026-12-05T12:05:00.000Z",hash:h})+"\n"));
 const second={...games[1],gameId:"2026_14_KC_DEN",home:"DEN",away:"KC"};
 await seed(a,[w({gameId:second.gameId,eventStartsAt:second.startAt,team:second.home,opponent:second.away,hourStart:second.startAt,hourEnd:"2026-12-07T19:00:00Z"})]);
 const r=await run({archive:a,at:AT,games:[games[0],second],history:hist(),requireFresh:true});
 assert.equal(r.weatherVerifiedGames,1);assert.equal(r.gamesWithoutVerifiedForecast,1);
});
test("corrected same game scope invalidates a prior identical-input marker",async()=>{
 const a=fake();await seed(a,[w()]);
 const x=await run({archive:a,at:AT,games,history:hist(),requireFresh:true});
 assert.equal(x.weatherVerifiedGames,1);
 const changed=[games[0],{...games[1],startAt:"2026-12-07T19:00:00.000Z"}];
 const y=await run({archive:a,at:AT,games:changed,history:hist(),requireFresh:true});
 assert.equal(y.status,"upcoming_context_readback_verified");
 assert.notEqual(x.inputsDigest,y.inputsDigest);
});
test("a fresh unrelated packet alone must not certify the requested schedule",async()=>{
 const a=fake();await seed(a,[w()]);
 const r=await run({archive:a,at:AT,games:[{...games[0],startAt:"2026-12-07T01:30:00Z"}],history:hist(),requireFresh:true});
 assert.equal(r.status,"skipped_upstream_weather_receipt_no_exact_fresh_forecast");
 assert.equal(r.weatherEvidence.scopeMismatchRows,1);assert.equal(r.written,false);
});
test("duplicate conflicting game scopes and same-issue conflicting forecasts fail closed",()=>{
 const {exactWeather}=require("../scripts/morning-nfl-upcoming-context.cjs");
 const p={hash:"a",readbackAt:"2026-12-06T12:05:00Z",rows:[w()]};
 const p2={...p,hash:"b",rows:[w({forecastDigest:"c".repeat(64),temperatureF:40})]};
 for(const [ps,gs] of [[[p],[games[0],{...games[0],startAt:"2026-12-07T01:30:00Z"}]],[[p,p2],[games[0]]]]){
  const x=exactWeather(ps,gs,AT);
  assert.equal(x.weather.size,0);assert.equal(x.diagnostics.conflictingGames,1);
 }
 const alias=exactWeather([{...p,rows:[w({team:"JAC",opponent:"WSH"})]}],[{...games[0],home:"JAX",away:"WAS"}],AT);
 assert.equal(alias.weather.size,1);
});

test("latest exact issue selection is order-independent and missing teams never authenticate",()=>{
 const {exactWeather}=require("../scripts/morning-nfl-upcoming-context.cjs");
 const old={hash:"old",readbackAt:"2026-12-06T12:05:00Z",rows:[w({issuedAt:"2026-12-06T09:00:00Z"})]};
 const conflict={...old,hash:"conflict",rows:[{...old.rows[0],temperatureF:42}]};
 const fresh={hash:"fresh",readbackAt:"2026-12-06T12:05:00Z",rows:[w()]};
 for(const ps of [[old,conflict,fresh],[fresh,old,conflict]])assert.equal(exactWeather(ps,[games[0]],AT).weather.get(games[0].gameId).packet,"fresh");
 const missing={...fresh,rows:[w({team:undefined,opponent:undefined})]};
 assert.equal(exactWeather([missing],[{...games[0],home:undefined,away:undefined}],AT).weather.size,0);
});
