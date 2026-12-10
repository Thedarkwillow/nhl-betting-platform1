"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const T=require("../src/teammate-absence.cjs");
test("with/without splits only inside the teammate's span on the team; out teammates shift the pick",()=>{
 const h=[];const day=i=>new Date(Date.parse("2026-11-01T00:00:00Z")+i*86400000).toISOString();
 for(let i=0;i<20;i++){const e="g"+i,miss=i%4===0&&i>0&&i<19;
  h.push({sport:"NBA",market:"points",playerId:"P",team:"AAA",eventId:e,startAt:day(i),value:miss?30:18});
  if(!miss)h.push({sport:"NBA",market:"points",playerId:"STAR",team:"AAA",eventId:e,startAt:day(i),value:28});}
 const ix=T.index(h),s=T.split(ix,{playerId:"P",team:"AAA",market:"points",line:22.5,teammateId:"STAR",before:day(30)});
 a.equal(s.withoutTeammate.n,4);a.equal(s.withTeammate.n,16);a.equal(s.higherRateWithout,1);a.equal(s.higherRateWith,0);
 const r=T.impact(ix,{playerId:"P",team:"AAA",market:"points",line:22.5},[{playerId:"STAR",status:"Out"},{playerId:"P",status:"Out"}],day(30));
 a.equal(r.teammatesOut,1);a.equal(r.shift,null,"needs 5 without-games for a shift");
 const r2=T.impact(ix,{playerId:"P",team:"AAA",market:"points",line:22.5},[{playerId:"STAR",status:"Questionable"}],day(30));a.equal(r2.teammatesUncertain,1);
 a.equal(T.split(ix,{playerId:"P",team:"AAA",market:"points",line:22.5,teammateId:"NEVER",before:day(30)}),null);
});
