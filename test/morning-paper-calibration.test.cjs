"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {frame,grade,fit,evaluate,organize,hash}=require("../src/morning-paper-calibration.cjs");
const {storeFrame,verifyRead}=require("../scripts/morning-paper-research.cjs");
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
