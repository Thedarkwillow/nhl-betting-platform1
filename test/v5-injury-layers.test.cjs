"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const L=require("../src/v5-injury-layers.cjs"),T=require("../src/teammate-absence.cjs");
const day=i=>new Date(Date.parse("2026-11-01T00:00:00Z")+i*86400000).toISOString();
function hist(){const h=[];for(let i=0;i<40;i++){const e="g"+i,miss=i%4===0;
 h.push({market:"points",playerId:"P",team:"AAA",opponent:"BBB",eventId:e,startAt:day(i),value:miss?28:18,workload:{unit:"minutes",value:miss?36:28}});
 if(!miss)h.push({market:"points",playerId:"STAR",team:"AAA",opponent:"BBB",eventId:e,startAt:day(i),value:30,workload:{unit:"minutes",value:36}});
 h.push({market:"points",playerId:"D",team:"BBB",opponent:"AAA",eventId:e,startAt:day(i),value:10});
 h.push({market:"points",playerId:"Q",team:"CCC",opponent:"BBB",eventId:"o"+i,startAt:day(i),value:i%3===0?30:20});
 if(i%3!==0)h.push({market:"points",playerId:"RIM",team:"BBB",opponent:"CCC",eventId:"o"+i,startAt:day(i),value:8});
 h.push({market:"points",playerId:"Z",team:"BBB",opponent:"CCC",eventId:"o"+i,startAt:day(i),value:12});}
 return h;}
test("workload redistribution raises expected minutes when the starter is out",()=>{
 const h=hist(),ix=T.index(h),r=L.redistribution(ix,{playerId:"P",team:"AAA",market:"points",line:22.5,outIds:["STAR"],before:day(41)});
 a.ok(r.workloadDelta>4);a.ok(r.p>0.5);a.equal(L.redistribution(ix,{playerId:"P",team:"AAA",market:"points",line:22.5,outIds:[],before:day(41)}),null);
});
test("opponent absence: production allowed rises when the opponent's rim protector sits",()=>{
 const h=hist(),ix=T.index(h),r=L.opponentEffect(ix,h,{playerId:"Q",opponent:"BBB",market:"points",line:24.5,outIds:["RIM"],before:day(41)});
 a.ok(r&&r.ratio>1);
});
test("status miss rates and full-distribution mixture",()=>{
 const m=L.statusMissRates([{status:"Questionable",appeared:true},{status:"Questionable",appeared:false},{status:"Out",appeared:false}]);
 a.equal(m.questionable.n,2);a.ok(m.out.missRate>0.5);
 a.equal(L.questionableMixture(0.4,0.7,0.5),0.55);a.equal(L.questionableMixture(0.4,null,0.5),null);
});
test("redistribution follows the sport's workload unit (NHL ice minutes)",()=>{
 const h=[];for(let i=0;i<40;i++){const e="g"+i,miss=i%4===0;
  h.push({market:"sog",playerId:"W",team:"NHL1",eventId:e,startAt:day(i),value:miss?4:2,workload:{unit:"ice_minutes",value:miss?20:15}});
  if(!miss)h.push({market:"sog",playerId:"C1",team:"NHL1",eventId:e,startAt:day(i),value:3,workload:{unit:"ice_minutes",value:21}});}
 const r=L.redistribution(T.index(h),{playerId:"W",team:"NHL1",market:"sog",line:2.5,outIds:["C1"],before:day(41)});a.ok(r.workloadDelta>2);a.ok(r.p>0.5);
});
test("unavailable layers report why (counts only)",()=>{
 const L2=require("../src/v5-injury-layers.cjs"),T2=require("../src/teammate-absence.cjs"),w={};
 a.equal(L2.redistribution(T2.index([]),{playerId:"P",team:"AAA",market:"points",line:1.5,outIds:["X"],before:"2026-12-01T00:00:00Z"},w),null);a.ok(typeof w.reason==="string");
 const o={};a.equal(L2.opponentEffect(T2.index([]),[],{playerId:"P",opponent:"BBB",market:"points",line:1.5,outIds:["X"],before:"2026-12-01T00:00:00Z"},o),null);a.equal(o.reason,"fewer_than_10_opponent_games");
});
