"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {run}=require("../scripts/publish-paper-grade-performance.cjs");
const row=(o={})=>({platform:"Underdog",sport:"NBA",market:"points",period:"full_game",eventId:"e",playerId:"p",offerId:"secret",line:20.5,tier:"standard",model:"m",slot:"09",
 sides:["Higher","Lower"],asOf:"2026-12-06T17:08:00Z",probability:{higher:0.7,lower:0.3,tie:0},baseline:{higher:0.5,lower:0.5,tie:0},outcome:"pending",...o});
const store=docs=>({read:async k=>docs[k]?Buffer.from(JSON.stringify(docs[k])):null});
test("merges primary and recovery settlements, resolves pending, publishes no identifiers",async()=>{
 const doc=g=>({kind:"restricted_morning_paper_settlement_v1",grades:g});
 const s=await run(store({"morning/paper-cal-v1/assessments/2026-12-06.json":doc([row()]),
  "morning/paper-cal-v1/assessments/2026-12-07.json":doc([row({outcome:"higher",actual:25})])}),{now:()=>new Date("2026-12-07T20:00:00Z")});
 a.equal(s.overall.correct,1);a.equal(s.overall.pending,0);a.equal(s.sources.settlementDocuments,2);
 a.equal(/secret|"playerId"/.test(JSON.stringify(s)),false);
});
test("missing or invalid settlements stop safely",async()=>{
 await a.rejects(run(store({}),{now:()=>new Date("2026-12-07T20:00:00Z")}),/no_settlement_archive/);
 await a.rejects(run(store({"morning/paper-cal-v1/assessments/2026-12-07.json":{kind:"x"}}),{now:()=>new Date("2026-12-07T20:00:00Z")}),/invalid_settlement_archive/);
});


test("historical requested forecasts discover immutable intraday-only grades after Pacific midnight and two-day rollover",async()=>{
 const {load}=require("../scripts/publish-paper-grade-performance.cjs");
 const original=row({asOf:"2026-12-07T01:00:00Z",startAt:"2026-12-07T04:00:00Z"});
 const resolved={...original,outcome:"higher",actual:25,officialFinalAt:"2026-12-07T07:00:00Z"};
 const doc=g=>({kind:"restricted_morning_paper_settlement_v1",grades:g});
 const archive=store({"morning/paper-cal-v1/assessments/2026-12-10.json":doc([original]),
  "morning/paper-cal-v1/assessments/2026-12-07-intraday-2330.json":doc([resolved])});
 const result=await load(archive,{now:()=>new Date("2026-12-10T20:00:00Z"),lookbackDays:7,historicalTargets:[original]});
 a.equal(result.rows.length,1);a.equal(result.rows[0].outcome,"higher");
 a.equal(result.sources.historicalIntraday.recoveredTargets,1);a.equal(result.sources.historicalIntraday.unresolvedTargets,0);
 a.equal(result.sources.historicalIntraday.completeDiscovery,true);
});

test("conflicting terminal archive grades are quarantined instead of overwritten or treated as pending",async()=>{
 const {load}=require("../scripts/publish-paper-grade-performance.cjs");
 const r=row({startAt:"2026-12-06T23:00:00Z",officialFinalAt:"2026-12-07T02:00:00Z",outcome:"higher",actual:25});
 const doc=g=>({kind:"restricted_morning_paper_settlement_v1",grades:g});
 const result=await load(store({"morning/paper-cal-v1/assessments/2026-12-06.json":doc([r]),
  "morning/paper-cal-v1/assessments/2026-12-07.json":doc([{...r,outcome:"lower",actual:18}])}),{now:()=>new Date("2026-12-07T20:00:00Z")});
 a.equal(result.rows.length,0);a.equal(result.conflictedRows.length,1);a.equal(result.sources.conflictingGradeAppearances,1);
});

test("qualification report connects retained older intraday grade and exact paired bands without any source collection",async()=>{
 const {createHash}=require("node:crypto"),{run:qualification}=require("../scripts/report-model-qualification.cjs");
 const day="2026-12-10",base="morning/challenger-pregame-v1/"+day;
 const original=row({asOf:day+"T14:00:00Z",startAt:day+"T23:00:00Z",baseline:{higher:.6,lower:.4,tie:0}});
 const x={sport:original.sport,platform:original.platform,tier:original.tier,market:original.market,line:original.line,
  offerId:original.offerId,asOf:original.asOf,startAt:original.startAt,pHigher:{v3:.7,v4:.65,v5:.6}};
 const doc={kind:"restricted_challenger_pregame_v1",date:day,revisions:{v3:"aaaaaaaaaaaaaaaa",v4:"cccccccccccccccc"},v5:{revision:"bbbbbbbbbbbbbbbb"},rows:[x]};
 const key=base+"/snapshot.json",digest=createHash("sha256").update(JSON.stringify(doc)).digest("hex");
 const settled={...original,outcome:"higher",actual:25,officialFinalAt:"2026-12-11T02:00:00Z"};
 const archive=store({[key]:doc,[base+"/index/0.json"]:{key,digest,readbackAt:day+"T15:00:00Z"},
  "morning/paper-cal-v1/assessments/2026-12-14.json":{kind:"restricted_morning_paper_settlement_v1",grades:[original]},
  "morning/paper-cal-v1/assessments/2026-12-11-intraday-2330.json":{kind:"restricted_morning_paper_settlement_v1",grades:[settled]}});
 const q=await qualification(archive,{now:()=>new Date("2026-12-14T20:00:00Z")});
 a.equal(q.snapshots,1);a.equal(q.qualifiedSlices,0);a.equal(q.slices.length,3);
 a.equal(q.gradeSources.historicalIntraday.recoveredTargets,1);
 a.equal(q.standardConfidenceBands.groups[0].bands[0].pairedDecided,1);
 a.equal(q.standardConfidenceBands.groups[0].bands[0].metrics.v5.hitRate,1);
 a.equal(q.v4V5ConfidenceAudit.groups.find(g=>g.market===null).live.pairedDecided,1);
 a.doesNotMatch(JSON.stringify(q),/secret|"offerId"|"playerId"|"eventId"/);
});



test("qualification report adds the V1-V5 common cohort from original snapshots without changing slices",async()=>{
 const {createHash}=require("node:crypto"),R=require("../scripts/report-model-qualification.cjs"),rev=c=>c.repeat(16);
 const day="2026-12-10",base="morning/challenger-pregame-v1/"+day,sha=d=>createHash("sha256").update(JSON.stringify(d)).digest("hex");
 const settled=row({asOf:day+"T14:00:00Z",startAt:day+"T23:00:00Z",baseline:{higher:.6,lower:.4,tie:0},outcome:"higher",actual:25,officialFinalAt:"2026-12-11T02:00:00Z"});
 const x={sport:settled.sport,platform:settled.platform,tier:settled.tier,market:settled.market,line:settled.line,offerId:settled.offerId,asOf:settled.asOf,startAt:settled.startAt};
 const doc={kind:"restricted_challenger_pregame_v1",date:day,revisions:{v1:rev("1"),v2:rev("2"),v3:rev("a"),v4:rev("c")},v5:{revision:rev("b")},rows:[{...x,pHigher:{v1:.55,v2:.45,v3:.7,v4:.65,v5:.6}}]};
 const rescore={kind:"restricted_v5_pregame_rescore_v1",date:day,revisions:{v5_pregame:rev("d")},rows:[{...x,pHigher:{v5_pregame:.62}}]};
 const key=base+"/snapshot.json",rkey=base+"/rescore.json";
 const archive=store({[key]:doc,[base+"/index/0.json"]:{key,digest:sha(doc),readbackAt:day+"T15:00:00Z"},
  [rkey]:rescore,[base+"/v5-pregame-index/0.json"]:{key:rkey,digest:sha(rescore),readbackAt:day+"T21:00:00Z"},
  "morning/paper-cal-v1/assessments/2026-12-11.json":{kind:"restricted_morning_paper_settlement_v1",grades:[settled]}});
 const q=await R.run(archive,{now:()=>new Date("2026-12-14T20:00:00Z")}),v=q.v1V5PairedResearch;
 a.equal(q.v5PregameRescores,1);a.equal(q.qualifiedSlices,0);a.equal(v.status,"complete");a.equal(v.modelApproved,false);
 a.equal(v.groups.length,1);a.equal(v.groups[0].decided,1);a.equal(v.rejected.incomplete,0);
 a.equal(q.v5PriorProfileResearch.status,"before_first_capture");
 a.equal(v.groups[0].allDecisionProbability.v2.hitRate,0);a.equal(v.groups[0].allDecisionProbability.v5.hitRate,1);
 a.doesNotMatch(JSON.stringify(q),/"(playerId|eventId|offerId|player)"/);
});

test("the common cohort never risks the qualification report: low heap skips it and an audit error is contained",()=>{
 const {pairedCohort}=require("../scripts/report-model-qualification.cjs");let collected=0,ran=0;
 const low=pairedCohort([],[],{available:()=>1e8,collect:()=>{collected++;},audit:()=>{ran++;}});
 a.deepEqual([low.status,low.groups.length,collected,ran],["skipped_insufficient_heap",0,1,0]);
 let free=1e8;a.equal(pairedCohort([],[],{available:()=>free,collect:()=>{free=2e9;}}).status,"complete");
 a.equal(pairedCohort([],[],{available:()=>2e9,audit:()=>{throw Error("x");}}).status,"paired_research_failed");
});

test("prior-profile research reuses loaded evidence under a read cap and is contained when it cannot run",async()=>{
 const {profileResearch}=require("../scripts/report-model-qualification.cjs"),t=Date.parse("2026-12-23T20:00:00Z"),heap={available:()=>2e9,collect:()=>{}};
 const snaps=[{}],rows=[{}];let seen;
 const r=await profileResearch({},snaps,rows,t,{...heap,reader:async(a0,s,g,o)=>{seen=[s===snaps,g===rows,o];return {status:"no_verified_feature_rows",results:[]};}});
 a.deepEqual(seen,[true,true,{now:t,days:3,maxReads:2000}]);a.equal(r.status,"no_verified_feature_rows");
 const reads=[],empty=await profileResearch({read:async k=>{reads.push(k);return null;}},[],[],t,heap);
 a.equal(empty.status,"no_verified_feature_rows");a.equal(empty.modelApproved,false);a.equal(reads.length,3);
 a.equal((await profileResearch({},[],[],t,{...heap,available:()=>1e8})).status,"skipped_insufficient_heap");
 a.equal((await profileResearch({},[],[],t,{...heap,reader:async()=>{throw Error("x");}})).status,"profile_research_failed");
});

test("expanded recovery locates grades in an older third settlement and targets game day rather than only capture day",async()=>{
 const {load}=require("../scripts/publish-paper-grade-performance.cjs");
 const original=row({asOf:"2026-12-03T17:00:00Z",startAt:"2026-12-06T23:00:00Z"});
 const settled={...original,outcome:"higher",actual:25,officialFinalAt:"2026-12-07T02:00:00Z"};
 const doc=g=>({kind:"restricted_morning_paper_settlement_v1",grades:g});
 const result=await load(store({"morning/paper-cal-v1/assessments/2026-12-10.json":doc([original]),
  "morning/paper-cal-v1/assessments/2026-12-06-intraday-2330.json":doc([]),
  "morning/paper-cal-v1/assessments/2026-12-06-intraday-2300.json":doc([]),
  "morning/paper-cal-v1/assessments/2026-12-06-intraday-2230.json":doc([settled])}),{now:()=>new Date("2026-12-10T20:00:00Z"),lookbackDays:10,historicalTargets:[original]});
 a.equal(result.rows[0].outcome,"higher");a.equal(result.sources.historicalIntraday.recoveredTargets,1);
 a.equal(result.sources.historicalIntraday.documents,3);
});

test("bounded deeper recovery finds a grade stranded behind eight newer intraday archives",async()=>{
 const {load}=require("../scripts/publish-paper-grade-performance.cjs");
 const original=row({asOf:"2026-12-06T17:00:00Z",startAt:"2026-12-06T23:00:00Z"});
 const settled={...original,outcome:"higher",actual:25,officialFinalAt:"2026-12-07T02:00:00Z"};
 const doc=g=>({kind:"restricted_morning_paper_settlement_v1",grades:g}),base="morning/paper-cal-v1/assessments/";
 const docs={[base+"2026-12-10.json"]:doc([original]),[base+"2026-12-06-intraday-1930.json"]:doc([settled])};
 for(const h of ["2330","2300","2230","2200","2130","2100","2030","2000"])docs[base+"2026-12-06-intraday-"+h+".json"]=doc([]);
 const result=await load(store(docs),{now:()=>new Date("2026-12-10T20:00:00Z"),lookbackDays:7,historicalTargets:[original]});
 a.equal(result.rows[0].outcome,"higher");a.equal(result.sources.historicalIntraday.recoveredTargets,1);
 a.equal(result.sources.historicalIntraday.additionalDocuments,1);a.equal(result.sources.historicalIntraday.completeDiscovery,true);
});
