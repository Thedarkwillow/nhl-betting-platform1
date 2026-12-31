"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {scanHistoricalIntraday:scan}=require("../src/historical-intraday-discovery.cjs");
const params=(o={})=>({dates:[["new",new Set(["n"])],["old",new Set(["o"])]],keysForDate:d=>Array.from({length:12},(_,i)=>d+i),read:async()=>({bytes:1}),retain:()=>{},priority:()=>keys=>keys.has("o")?2:1,perDate:8,additional:2,budgetMs:12000,...o});
test("keeps all initial reads and prioritizes unresolved dates for deeper exact archive discovery",async()=>{
 const read=[],retained=[];
 const r=await scan(params({read:async k=>{read.push(k);return {bytes:3,id:k};},retain:({id})=>retained.push(id)}));
 a.deepEqual(read,[...Array.from({length:8},(_,i)=>"new"+i),...Array.from({length:10},(_,i)=>"old"+i)]);
 a.deepEqual(retained,read);a.equal(new Set(read).size,read.length);
 a.equal(r.additionalDocuments,2);a.equal(r.documents,18);a.equal(r.bytesRead,54);a.equal(r.fullyProbedDays,0);a.equal(r.completeDiscovery,false);
});
test("counts missing keys as probed, but never claims exhaustive discovery for unread keys",async()=>{
 const r=await scan(params({read:async k=>Number(k.replace(/^[a-z]+/,""))<9?{bytes:1}:null,additional:4}));
 a.equal(r.documents,18);a.equal(r.keysProbed,24);a.equal(r.fullyProbedDays,2);a.equal(r.completeDiscovery,true);
});
test("additional reads share original budget and errors fail closed",async()=>{
 let t=0;
 const r=await scan(params({clock:()=>t,budgetMs:17,read:async()=>{t++;return {bytes:1};},additional:10}));
 a.equal(r.documents,17);a.equal(r.additionalDocuments,1);a.equal(r.budgetLimited,true);a.equal(r.completeDiscovery,false);
 await a.rejects(scan(params({read:async()=>{throw Error("bad archive");}})),/bad archive/);
});

const Q=require("../src/model-qualification.cjs");
const {targetGradeIndex,historicalScope,futureJoinChanges}=require("../src/historical-intraday-discovery.cjs");
const offer=(o={})=>({sport:"NBA",platform:"PrizePicks",offerId:"offer",asOf:"2026-12-01T15:00:00Z",startAt:"2026-12-01T23:00:00Z",market:"points",eventId:"event",playerId:"player",period:"full_game",line:10.5,tier:"standard",sides:["Higher","Lower"],baseline:{higher:.5,lower:.5,tie:0},outcome:"pending",...o});
test("target-only grade index is an exact projection of the original index, including all colliding slots and quarantines",()=>{
 const pending=offer(),settled=offer({outcome:"higher",actual:12,officialFinalAt:"2026-12-02T03:00:00Z"}),early={...settled,officialFinalAt:"2026-12-02T02:00:00Z"},other=offer({offerId:"other"}),bad=offer({offerId:"bad"}),conflicting={...bad,eventId:"different"},quarantined=offer({offerId:"held",outcome:"conflict"});
 const saved=new Map([["slot1",pending],["slot2",settled],["slot3",early],["slot4",other],["slot5",bad],["slot6",conflicting],["slot7",offer({offerId:"skip"})]]),conflicts=new Map([["slot8",quarantined]]);
 const keys=new Map([pending,other,bad,quarantined,offer({offerId:"missing"})].map(x=>[Q.gradeJoinKey(x),x]));
 const baseline=Q.indexGrades([...saved.values(),...conflicts.values()]);
 const expected=new Map([...baseline].filter(([k])=>keys.has(k)));
 a.deepEqual(targetGradeIndex(saved,conflicts,keys),expected);
 a.equal(expected.get(Q.gradeJoinKey(pending)).row,early);
 a.equal(expected.get(Q.gradeJoinKey(bad)).conflict,true);
 a.equal(expected.get(Q.gradeJoinKey(quarantined)).conflict,true);
 a.equal(targetGradeIndex(saved,conflicts,new Map()).size,0);
});
test("future-only date telemetry retains early voids, pending evidence and conflicts, and distinguishes invalid start clocks",()=>{
 const t=Date.parse("2026-12-03T20:00:00Z");
 const future=offer({offerId:"f",startAt:"2026-12-04T23:00:00Z"}),f2=offer({offerId:"f2",startAt:"2026-12-04T23:00:00Z"}),f3=offer({offerId:"f3",startAt:"2026-12-04T23:00:00Z"}),started=offer({offerId:"s",startAt:"2026-12-03T20:00:00Z"}),unknown=offer({offerId:"u",startAt:"bad"});
 const key=Q.gradeJoinKey,needs=new Map([future,f2,f3,started,unknown].map(x=>[key(x),x]));
 const byDate=new Map([["2026-12-01",new Set([key(future),key(f2),key(f3)])],["2026-12-02",new Set([key(started),key(future)])],["2026-11-30",new Set([key(unknown)])]]);
 const scope=historicalScope(needs,byDate,t);
 a.deepEqual(scope.counts,{startedTargets:1,futureTargets:3,unknownStartTargets:1,futureOnlyTargetedDays:1});
 a.deepEqual([...scope.futureOnlyDates],["2026-12-01"]);
 const before=Q.indexGrades([f2]),after=Q.indexGrades([{...future,outcome:"void"},f2,{...f2,eventId:"conflict"},f3]);
 a.deepEqual(futureJoinChanges(scope.futureKeys,before,after),{futureEvidenceChanged:3,futureNewMissingToPresent:2,futureNewConflict:1,futureNewTerminal:1});
 a.equal(Q.gradeOutcomeReason(future,after.get(key(future)).row),"void");
 a.equal(futureJoinChanges(scope.futureKeys,after,after).futureEvidenceChanged,0);
});
test("future-only date read counters do not omit, move or add any original scan reads",async()=>{
 const reads=[],baseline=await scan(params({read:async k=>{reads.push(k);return {bytes:3};}})),candidateReads=[];
 const candidate=await scan(params({futureOnlyDates:new Set(["old"]),read:async k=>{candidateReads.push(k);return {bytes:3};}}));
 a.deepEqual(candidateReads,reads);
 for(const k of ["keysProbed","documents","bytesRead","additionalDocuments","fullyProbedDays","completeDiscovery"])a.equal(candidate[k],baseline[k]);
 a.deepEqual([candidate.futureOnlyKeysProbed,candidate.futureOnlyDocuments,candidate.futureOnlyBytesRead],[10,10,30]);
});
test("historical load preserves a future-game pregame void while reporting future-only archive work",async()=>{
 const {load}=require("../scripts/publish-paper-grade-performance.cjs");
 const base="morning/paper-cal-v1/assessments/",t="2026-12-04T20:00:00Z",future=offer({startAt:"2026-12-06T23:00:00Z",slot:"09"}),voided={...future,outcome:"void"},doc=grades=>Buffer.from(JSON.stringify({kind:"restricted_morning_paper_settlement_v1",grades}));
 const docs=new Map([[base+"2026-12-04.json",doc([future])],[base+"2026-12-01-intraday-2330.json",doc([voided])]]);
 const r=await load({read:async k=>docs.get(k)??null},{now:()=>new Date(t),lookbackDays:7,historicalTargets:[future]});
 a.deepEqual(r.rows,[voided]);a.deepEqual(r.conflictedRows,[]);
 const h=r.sources.historicalIntraday;
 a.equal(h.recoveredTargets,1);a.equal(h.unresolvedTargets,0);a.equal(h.targetScope.futureTargets,1);
 a.equal(h.targetScope.futureOnlyTargetedDays,2);a.equal(h.futureOnlyDocuments,1);
 a.equal(h.targetScope.futureEvidenceChanged,1);a.equal(h.targetScope.futureNewTerminal,1);
});
