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

// Synthetic NHL league with a home/away signal, so the development holdout has fitted, scored rows.
function league({seed=11,players=10,games=60}={}){
 let s=seed;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
 const pois=mu=>{const L=Math.exp(-mu);let k=0,p=1;do{k++;p*=rnd();}while(p>L);return k-1;};
 const T=["BOS","TBL","NJD","LAK","SJS","TOR","MTL","UTA"],finals=[],grades=[],start=Date.parse("2026-10-20T20:00:00Z");
 for(let p=0;p<players;p++)for(let g=0;g<games;g++){
  const mu=1.5+p%5,team=T[p%8],t=start+g*86400000,startAt=new Date(t).toISOString(),home=(g+p)%2===0,opponent=T[(p+1+g)%8]===team?T[(p+2+g)%8]:T[(p+1+g)%8];
  const v=pois(mu*(home?1.35:0.7)),base={sport:"NHL",market:"sog",eventId:"e"+g+"_"+p,playerId:"p"+p,startAt,team,opponent};
  finals.push({...base,availableAt:new Date(t+4*3600000).toISOString(),value:v,officialFinal:true,workload:{unit:"ice_minutes",value:18},venueV2:home?"home":"away"});
  if(g>=25)for(const platform of ["PrizePicks","Underdog"])grades.push({...base,platform,tier:"standard",line:mu-0.5,period:"full_game",asOf:new Date(t-3*3600000).toISOString(),outcome:v>mu-0.5?"higher":"lower",probability:{higher:0.5,lower:0.5},baseline:{higher:0.5,lower:0.5}});
 }
 return {finals,grades};
}
test("V5 report is byte-identical when V4's discarded ablation refits are skipped",()=>{
 const E=require("../scripts/evaluate-challenger-v5.cjs"),{GROUP_LISTS}=require("../src/ablation-skip.cjs");
 const before=JSON.stringify(GROUP_LISTS),options=()=>({generatedAt:"2026-12-20T00:00:00.000Z",quotes:g=>g.playerId<"p5"?0.55:null,reserve:{opensFrom:null}});
 let d=league();const full=E.evaluateReport(d.grades,d.finals,options(),{skipDiscarded:false});
 d=league();const fast=E.evaluateReport(d.grades,d.finals,options());
 assert.ok(full.development.rows.paired>50);assert.ok(full.development.models.v5.n>50);
 assert.equal(JSON.stringify(fast),JSON.stringify(full));
 assert.equal(JSON.stringify(GROUP_LISTS),before);
 // The V4 group list is restored after an error, and only V4's list is touched.
 assert.throws(()=>E.evaluateReport(d.grades,d.finals,{get generatedAt(){assert.equal(Object.keys(GROUP_LISTS.v4).length,0);assert.ok(Object.keys(GROUP_LISTS.v3).length>0);throw Error("x");}}),/^Error: x$/);
 assert.equal(JSON.stringify(GROUP_LISTS),before);
});
