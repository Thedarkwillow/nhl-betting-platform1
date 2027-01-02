"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {ROLE_RULE,rulePicks}=require("../src/role-shape-rule.cjs"),F=require("../scripts/role-shape-forward.cjs");
const row=o=>({platform:"Underdog",sport:"NFL",eventId:"2026_17_WAS_JAX",playerId:"p",market:"receptions",offerId:"1",line:3.5,slate:"2027-01-02",asOf:"2027-01-02T15:55:00Z",p:0.62,anchored:0.52,result:"higher",...o});
test("one pick per prop, PrizePicks first, earliest forecast, weak and early games left out",()=>{
 const xs=rulePicks([row({}),row({platform:"PrizePicks",p:0.35,asOf:"2027-01-02T18:55:00Z"}),row({platform:"PrizePicks",p:0.38}),row({playerId:"weak",p:0.59}),row({playerId:"old",slate:"2027-01-01"}),row({playerId:"push",result:"push"})]);
 assert.equal(xs.length,1);assert.deepEqual([xs[0].platform,xs[0].p,xs[0].side,xs[0].hit],["PrizePicks",0.38,"lower",0]);
});
test("only open full-game NFL Standard offers are frozen",()=>{
 const t=Date.parse("2027-01-02T15:55:00Z"),r={sport:"NFL",platform:"PrizePicks",tier:"standard",period:"full_game",asOf:"2027-01-02T14:00:00Z",startAt:"2027-01-02T21:30:00Z"};
 assert.equal(F.eligible(r,t),true);for(const o of [{tier:"goblin"},{sport:"NBA"},{startAt:"2027-01-02T16:05:00Z"},{period:"first_half"},{asOf:"2027-01-02T16:00:00Z"}])assert.equal(F.eligible({...r,...o},t),false);
});
test("freeze archives an immutable document that the reader finds, and skips capture windows",async()=>{
 const S=new Map(),a={read:async k=>S.get(k)??null,putIfAbsent:async(k,b)=>{if(!S.has(k))S.set(k,b);}};
 const C=require("../scripts/challenger-pregame-snapshot.cjs"),old=C.todaysRows;
 // A receiver whose games are 3 or 5 catches, with enough similar players to fit on.
 const finals=[],base=Date.parse("2025-09-01T17:00:00Z");
 for(let p=0;p<40;p++)for(let g=0;g<20;g++){const s=base+g*7*86400000;finals.push({sport:"NFL",market:"receptions",playerId:"p"+p,eventId:"g"+g+"_"+(p%8),startAt:new Date(s).toISOString(),availableAt:new Date(s+86400000).toISOString(),value:(p+g)%2?3:5,officialFinal:true,team:"BUF",opponent:"MIA",venue:"home",workload:{unit:"targets",value:6}});}
 C.todaysRows=async()=>[{sport:"NFL",platform:"PrizePicks",tier:"standard",period:"full_game",market:"receptions",offerId:"o",playerId:"p1",eventId:"2026_17_MIA_BUF",line:5.5,team:"BUF",opponent:"MIA",asOf:"2027-01-02T14:00:00Z",startAt:"2027-01-02T21:30:00Z"}];
 try{
  const t=Date.parse("2027-01-02T15:55:00Z"),r=await F.freeze(a,{now:()=>t,history:()=>finals});
  assert.equal(r.status,"frozen");assert.equal(r.scored,1);
  const rows=await F.readForecasts(a,"2027-01-02","2027-01-02");assert.equal(rows.length,1);assert.ok(rows[0].p<0.2);assert.ok(rows[0].anchored>rows[0].p&&rows[0].anchored<0.5);
  assert.equal((await F.freeze(a,{now:()=>Date.parse("2027-01-02T14:00:00Z"),history:()=>finals})).status,"protected_window_skip");
  const done=[...finals,{market:"receptions",playerId:"p1",eventId:"2026_17_MIA_BUF",value:3}],rep=await F.report(a,{now:()=>Date.parse("2027-01-05T21:20:00Z"),history:()=>done});
  assert.equal(rep.soFar.n,1);assert.equal(rep.soFar.mean,1);assert.equal(rep.judgement.status,"collecting");
 }finally{C.todaysRows=old;}
});
test("the on-time snapshot dispatch starts a freeze, and only Tuesday's cron reports",()=>{
 const fs=require("node:fs"),path=require("node:path"),wf=n=>fs.readFileSync(path.join(__dirname,"../.github/workflows",n),"utf8");
 const y=wf("role-shape-forward.yml"),name=/^name: (.+)$/m.exec(wf("challenger-pregame-snapshot.yml"))[1];
 assert.ok(y.includes("workflow_run:\n    workflows: ['"+name+"']\n    types: [requested]\n    branches: [main]"));
 assert.ok(y.includes("github.event.workflow_run.event == 'workflow_dispatch'"));
 assert.ok(y.includes("inputs.mode || (github.event.schedule == '20 21 * * 2' && 'report' || 'freeze')"));
});
