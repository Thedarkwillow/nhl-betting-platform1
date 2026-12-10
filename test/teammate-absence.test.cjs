"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const T=require("../src/teammate-absence.cjs");
const day=i=>new Date(Date.parse("2026-11-01T00:00:00Z")+i*86400000).toISOString();
function build(missFn,n=40){const h=[];for(let i=0;i<n;i++){const e="g"+i,miss=missFn(i);
 h.push({market:"points",playerId:"P",team:"AAA",eventId:e,startAt:day(i),value:miss?30:18,workload:{unit:"minutes",value:miss?38:30}});
 if(!miss)h.push({market:"points",playerId:"STAR",team:"AAA",eventId:e,startAt:day(i),value:28});
 h.push({market:"points",playerId:"BENCH",team:"AAA",eventId:e,startAt:day(i),value:5});}return T.index(h);}
test("new absence with a real effect is flagged after shrinkage and Holm; workload explains it",()=>{
 const ix=build(i=>i%3===0&&i>0);
 const r=T.impact(ix,{sport:"NBA",playerId:"P",team:"AAA",market:"points",line:22.5},[{playerId:"STAR",status:"Out"}],day(40));
 a.equal(r.newAbsences,1);a.equal(r.shift,"higher");a.ok(r.withoutTeammateHigherRate<1,"shrunk below the raw 100%");
 a.ok(r.flagged.driver.volumeChange>0.2);
});
test("established absences are reported but never flagged (no double counting)",()=>{
 const ix=build(i=>i>=35);
 const r=T.impact(ix,{sport:"NBA",playerId:"P",team:"AAA",market:"points",line:22.5},[{playerId:"STAR",status:"Out"}],day(40));
 a.equal(r.establishedAbsences,1);a.equal(r.shift,null);a.equal(T.missedStreak(ix,"AAA","STAR",day(40)),5);
});
test("small samples are not flagged; p-value and intervals are reported",()=>{
 const ix=build(i=>i===10||i===20||i===30);
 const r=T.impact(ix,{sport:"NBA",playerId:"P",team:"AAA",market:"points",line:22.5},[{playerId:"STAR",status:"Out"}],day(40));
 a.equal(r.shift,null);a.ok(r.splits[0].withoutTeammate.ci95);a.ok(T.pTwo(3,3,0,37)<0.01);
});
