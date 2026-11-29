'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {plan,slotCount}=require('../scripts/independent-morning-quota-plan.cjs');
const now='2026-11-29T14:00:00.000Z',reset='2026-12-01T00:00:00.000Z';
const clock=Date.parse;
const row=(title,offers)=>({title,offers,observedAt:now,sourceStatus:'fresh',freshnessVerified:true});
const meta={platform:'PrizePicks',status:'authenticated_independent_metadata',checkedAt:now,chargedCredits:0,
 quota:{usageUnit:'credits',remainingCredits:200,resetAt:reset},traditionalSportRows:[row('NBA',1001),row('NHL',500),row('NFL',0)],
 rows:[row('CS2',22),row('CS2',20),row('DOTA2',15)]};
const calc=(x={})=>plan({...meta,...x},now,{pagesize:1000,protect:{requests:100,credits:30}});
test('projects both Pacific slots through exact reset and separates titles from core spending',()=>{
 const r=calc();a.equal(r.remainingPacificSlots,4);a.equal(r.corePerSlotEstimate,30);a.equal(r.coreThroughResetEstimate,120);
 a.equal(r.coreEstimateFitsCurrentCycle,true);a.equal(r.titles.find(x=>x.title==='CS2').status,'ambiguous_metadata');
 a.equal(r.titles.find(x=>x.title==='NFL').status,'reported_empty_not_offseason');a.equal(r.exactOffersRead,0);a.equal(r.automaticCaptureEnabled,false);
});
test('unknown balances, stale or absent leagues cannot certify affordability',()=>{
 a.equal(calc({quota:{usageUnit:'unknown',remainingCredits:9999,resetAt:reset}}).coreEstimateFitsCurrentCycle,null);
 a.equal(calc({traditionalSportRows:[row('NBA',100)]}).corePerSlotEstimate,null);
 a.equal(calc({checkedAt:'2026-11-29T13:50:00Z'}).verifiedBalance,null);
 a.equal(calc({quota:{usageUnit:'credits',remainingCredits:100,resetAt:reset}}).coreEstimateFitsCurrentCycle,false);
});
test('legacy quota not interpreted as credits, and slots never cross DST or quota boundary',()=>{
 const r=calc({quota:{usageUnit:'request',remainingRequests:150,resetAt:reset}});
 a.equal(r.corePerSlotEstimate,3);a.equal(r.coreThroughResetEstimate,12);a.equal(r.protectedReserve,100);
 a.equal(slotCount(clock('2026-11-01T13:00:00Z'),clock('2026-11-01T17:00:00Z')),1);
 a.equal(slotCount(clock('2026-11-01T14:00:01Z'),clock('2026-11-01T17:00:01Z')),1);
});
