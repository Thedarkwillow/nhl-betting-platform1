"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {frame,grade,fit,evaluate,organize,hash}=require("../src/morning-paper-calibration.cjs");
const {storeFrame,verifyRead,settle,gradeCoverage,nbaFinalRows,recoverNbaFinals}=require("../scripts/morning-paper-research.cjs");
const obs="2026-11-29T17:07:00.000Z",clock="2026-11-29T17:09:00.000Z",tip="2026-11-29T18:00:00.000Z";
const o={platform:"PrizePicks",sport:"NFL",market:"rushing_yards",offerId:"private",playerId:"player",
 eventId:"event",team:"BUF",opponent:"NYJ",startAt:tip,period:"full_game",line:4,tier:"standard",sides:["Higher","Lower"]};
const options={clock,obs,sourceDigest:hash("raw"),source:"unit test",slot:"09",date:"2026-11-29",trigger:"schedule",revision:"0".repeat(40)};
function historic(){
 return [0,1,2,3,4,5,6,7,8].map((value,i)=>({...o,eventId:"old-"+i,value,startAt:"2026-11-"+String(i+1).padStart(2,"0")+"T18:00:00Z",
  availableAt:"2026-11-16T18:00:00Z"}));
}
test("freeze exact original scope before start, keep baseline and zero-opportunity outcomes, exclude hindsight",()=>{
 const h=historic(),f=frame([o,{...o,offerId:"dupe"},{...o,market:"unknown"}],[...h,{...h[0],eventId:"future-log",value:999,
  availableAt:"2026-11-30T00:00Z"}],options);
 a.equal(f.rows.length,1);a.equal(f.rows[0].priorAppearances,9);a.equal(f.states.duplicate_threshold,1);
 a.equal(f.rows[0].baseline.lower>0,true);a.equal(f.rows[0].baseline.tie>0,true);
 a.equal(frame([{...o,line:4.5}],h,options).rows[0].probability.tie,0);
 a.equal(frame([o],h,{...options,clock:"2026-11-29T17:46:00Z",obs:"2026-11-29T17:40:00Z"}).rows.length,0);
});
test("persist raw current-line counts and keep the count baseline distinct from the forecast",()=>{
 const h=historic(),r=frame([o],h,options).rows[0];
 a.deepEqual(r.lineHistory.allAvailable,{n:9,higher:4,lower:4,tie:1});
 a.deepEqual(r.lineHistory.last5,{n:5,higher:4,lower:0,tie:1});
 a.deepEqual(r.lineHistory.last10,r.lineHistory.modelLast20);
 a.deepEqual(r.baseline,{higher:5/11.25,lower:5/11.25,tie:1.25/11.25});
 a.ok(r.probability.higher>r.baseline.higher);
 const v=frame([{...o,line:4.5}],h,options).rows[0];
 a.deepEqual(v.lineHistory.modelLast20,{n:9,higher:4,lower:5,tie:0});
});
test("do not count duplicates, explicit voids, missing, conflicts or current/future games",()=>{
 const h=historic();
 const extras=[h[0],{...h[1],value:999},{...h[2],eventId:"void",value:0,disposition:"verified_void"},
  {...h[2],eventId:"unverified",value:0,officialFinal:false},{...h[2],eventId:"missing",value:null},
  {...h[2],eventId:o.eventId},{...h[2],eventId:"future-result",availableAt:"2026-11-30T18:00:00Z"}];
 a.deepEqual(frame([o],[...h,...extras],options).rows[0].lineHistory.allAvailable,{n:8,higher:4,lower:3,tie:1});
});
test("all available history is visible but the v1 model window never exceeds 20",()=>{
 const h=Array.from({length:26},(_,i)=>({...o,eventId:"extra-"+i,value:i,startAt:new Date(Date.UTC(2026,9,i+1)).toISOString(),
  availableAt:"2026-11-16T18:00:00Z"}));
 const r=frame([o],h,options).rows[0];
 a.equal(r.lineHistory.allAvailable.n,26);a.equal(r.lineHistory.modelLast20.n,20);
 a.equal(r.priorAppearances,20);
});
test("create-only frame has an actual in-window pregame readback; not publishable across kickoff",async()=>{
 const f=frame([o],historic(),options),map=new Map(),a0={putIfAbsent:async(k,b)=>{if(map.has(k))return false;map.set(k,b);return true;},read:async k=>map.get(k)};
 const a1=await storeFrame(a0,"restricted",f,()=>clock);
 a.equal(a1.frozenRows,1);
 const receipt=JSON.parse(map.get("restricted/receipt.json"));
 a.equal(verifyRead(f,receipt),true);a.equal(verifyRead(f,{...receipt,readbackAt:tip}),false);
 const late=await storeFrame(a0,"late",f,()=>tip);a.equal(late.frozenRows,0);
 a.equal(map.has("late/receipt.json"),false);
});
test("grade verified zeros, exact ties, explicit voids and unknowns separately",()=>{
 const f=frame([o],historic(),options),d="2026-11-29T22:00Z",final={...o,availableAt:d,officialFinal:true};
 a.equal(grade(f,[{...final,value:4}],d)[0].outcome,"tie");
 a.equal(grade(f,[{...final,value:0}],d)[0].outcome,"lower");
 a.equal(grade(f,[{...final,disposition:"verified_void"}],d)[0].outcome,"void");
 a.equal(grade(f,[],d)[0].outcome,"pending");
 a.equal(grade(f,[{...final,value:0},{...final,value:5}],d)[0].outcome,"pending");
});
test("test only later untouched games and compare raw and historical hit-rate baselines on the same rows",()=>{
 const rows=[];
 for(let i=0;i<90;i++){
  const start=new Date(Date.UTC(2026,6,i+1,20)),asOf=new Date(+start-3600000).toISOString(),startAt=start.toISOString(),officialFinalAt=new Date(+start+4*3600000).toISOString();
  for(let j=0;j<6;j++)rows.push({...o,slot:"06",model:"model",eventId:"game-"+i,playerId:"p-"+j,asOf,startAt,officialFinalAt,
   probability:{higher:.64,lower:.36,tie:0},baseline:{higher:.53,lower:.47,tie:0},outcome:(i+j)%3?"higher":"lower",actual:(i+j)%3?5:0});
 }
 const fitAt="2026-08-15T00:00:00.000Z";
 const organized=[...organize(rows).values()][0], correction=fit(organized,fitAt);
 a.ok(correction&&correction.decisions>=150);
 const ev=evaluate(organized,{...correction,effectiveAt:fitAt});
 a.ok(ev.holdout.distinctGames>=30);
 a.equal(ev.holdout.againstRaw.decisionCount,ev.holdout.againstHitRate.decisionCount);
 a.ok(correction.decisions+ev.holdout.decisions<=organized.length);
 a.ok(ev.holdout.reliability.corrected.length);
});

test("daily scope totals reconcile original rows and keep missing freezes unknown",()=>{
 const scope={date:"2026-11-29",slot:"09",sport:"NBA",platform:"PrizePicks",lane:"scheduled"};
 const rows=Array.from({length:23},(_,i)=>({outcome:i<10?"higher":i<20?"lower":i===20?"tie":"pending"}));
 const result=gradeCoverage(scope,rows);
 a.equal(result.frozenRows,23);a.equal(result.officialStatResolved,21);
 a.deepEqual(result.outcomes,{higher:10,lower:10,tie:1,void:0,pending:2});
 a.equal(result.status,"pending_official_results");a.equal(result.platformSettlementVerified,false);
 a.equal(gradeCoverage(scope,[]).frozenRows,null);
 a.equal(gradeCoverage(scope,[]).status,"no_verified_freeze_receipt");
 a.throws(()=>gradeCoverage(scope,[{outcome:"invented"}]));
});
test("missed grading day recovers prior freeze, preserves primary, and retries pending results",async()=>{
 const map=new Map(),archive={putIfAbsent:async(k,b)=>{if(map.has(k))return false;map.set(k,b);return true;},read:async k=>map.get(k)};
 const f=frame([o],historic(),options);
 await storeFrame(archive,"morning/paper-cal-v1/2026-11-29/09/NFL/scheduled",f,()=>clock);
 const day="2026-12-01T19:00:00Z",late="2026-12-01T23:00:00Z";
 const first=await settle(archive,()=>day,{loadHistory:()=>[]});
 const scope=r=>r.dailyCoverage.scopes.find(s=>s.date==="2026-11-29"&&s.slot==="09"&&s.sport==="NFL"&&s.lane==="scheduled");
 a.equal(scope(first).frozenRows,1);a.equal(scope(first).outcomes.pending,1);
 a.equal(first.dailyCoverage.scopes.length,14*2*3*3);
 a.ok(first.dailyCoverage.unsupportedSports.some(s=>s.sport==="CS2"&&s.frozenRows===null));
 const primary=map.get("morning/paper-cal-v1/assessments/2026-12-01.json");
 const final={...o,value:5,availableAt:"2026-11-29T22:00Z",officialFinal:true};
 const second=await settle(archive,()=>late,{loadHistory:()=>[final]});
 a.equal(second.assessment,"recovery");a.equal(scope(second).outcomes.higher,1);
 a.equal(map.get("morning/paper-cal-v1/assessments/2026-12-01.json"),primary);
 const third=await settle(archive,()=>"2026-12-02T19:00:00Z",{loadHistory:()=>[{...final,value:1}]});
 a.equal(scope(third).outcomes.higher,1);
});

test("bounded NBA final recovery uses exact event, official clock and teams and preserves source readback",async()=>{
 const startAt="2026-11-29T23:00:00Z",observedAt="2026-11-30T03:00:00Z",clock=()=>"2026-11-30T19:00:00Z";
 const player=(personId,points)=>({personId,played:true,statistics:{points,reboundsTotal:3,assists:2,threePointersMade:1,steals:0,blocks:0,turnovers:1}});
 const team=(teamTricode,n)=>({teamTricode,players:Array.from({length:5},(_,i)=>player(n+i,i+10))});
 const payload=JSON.stringify({game:{gameId:"0022600041",gameStatus:3,gameTimeUTC:startAt,homeTeam:team("BOS",100),awayTeam:team("SAS",200)}});
 const packet={kind:"restricted_nba_paper_official_final_v1",source:"nba_web",observedAt,payload,payloadDigest:hash(payload),responseDigest:hash("official html")};
 const row={sport:"NBA",market:"points",eventId:"0022600041",startAt,team:"BOS",opponent:"SAS",playerId:"100",outcome:"pending"};
 a.equal(nbaFinalRows(packet,row,clock()).find(r=>r.playerId==="100"&&r.market==="points").value,10);
 for(const wrong of [{...row,startAt:"2026-11-29T23:01:00Z"},{...row,opponent:"NYK"},{...row,eventId:"0022600042"}])a.equal(nbaFinalRows(packet,wrong,clock()).length,0);
 a.equal(nbaFinalRows({...packet,payloadDigest:"0".repeat(64)},row,clock()).length,0);
 a.equal(nbaFinalRows(packet,row,"2026-11-29T23:30:00Z").length,0);
 const m=new Map(),archive={putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;},read:async k=>m.get(k)};
 const latest=[],stats={eventsAttempted:0,eventsVerified:0,unavailable:0},seen=new Set();let calls=0;
 await recoverNbaFinals(archive,[row,{...row,playerId:"101"}],latest,seen,stats,clock,async()=>{calls++;return packet;});
 a.equal(calls,1);a.deepEqual(stats,{eventsAttempted:1,eventsVerified:1,unavailable:0});
 a.ok(latest.some(r=>r.market==="points"&&r.playerId==="100"));
 const again=[];await recoverNbaFinals(archive,[row],again,new Set(),{eventsAttempted:0,eventsVerified:0,unavailable:0},clock,async()=>{throw Error("unexpected re-pull");});
 a.deepEqual(again,latest);
});
