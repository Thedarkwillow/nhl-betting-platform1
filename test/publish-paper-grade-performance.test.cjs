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
 a.deepEqual(seen,[true,true,{now:t,days:3,maxReads:12000}]);a.equal(r.status,"no_verified_feature_rows");
 const reads=[],empty=await profileResearch({read:async k=>{reads.push(k);return null;}},[],[],t,heap);
 a.equal(empty.status,"no_verified_feature_rows");a.equal(empty.modelApproved,false);a.equal(reads.length,3);
 a.equal((await profileResearch({},[],[],t,{...heap,available:()=>1e8})).status,"skipped_insufficient_heap");
 a.equal((await profileResearch({},[],[],t,{...heap,reader:async()=>{throw Error("x");}})).status,"profile_research_failed");
});

test("prior-profile research downloads each archived key once and still stops at the download cap",async()=>{
 const {profileResearch,readOnce}=require("../scripts/report-model-qualification.cjs"),t=Date.parse("2026-12-23T20:00:00Z"),heap={available:()=>2e9,collect:()=>{}};
 const asked=[],arc={read:async k=>{asked.push(k);return k.startsWith("none")?null:Buffer.from(k);}};
 const replay=captures=>async a0=>{for(let c=0;c<captures;c++)for(let h=0;h<25;h++)await a0.read((h<20?"none/":"packet/")+h,{missingOk:true});return {status:"research_evaluated",reads:captures*25,results:[]};};
 const r=await profileResearch(arc,[],[],t,{...heap,reader:replay(200)});
 a.deepEqual([r.status,r.reads,r.downloads,r.maxDownloads,asked.length],["research_evaluated",5000,25,2000,25]);
 const few=readOnce(arc,{maxReads:1});await few.read("a");await few.read("a");await a.rejects(few.read("b"),/profile_fit_read_budget/);
 // Kept bytes are bounded: the least recently used packet leaves first and is downloaded again, missing keys stay known.
 const small=readOnce({read:async k=>k==="gone"?null:Buffer.alloc(4,k)},{keptBytes:8});
 for(const k of ["gone","a","b","a","c","a","gone"])await small.read(k,{missingOk:true});a.equal(small.stats.downloads,4);
 a.equal((await small.read("b")).toString(),"bbbb");a.equal(small.stats.downloads,5);await a.rejects(small.read("gone"),/r2_read_denied/);
 // A failed download is not remembered.
 let n=0;const flaky=readOnce({read:async()=>{if(++n===1)throw Error("r2_transport_failed");return Buffer.from("ok");}});
 await a.rejects(flaky.read("x"),/r2_transport_failed/);a.equal((await flaky.read("x")).toString(),"ok");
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

// Compare the real qualification consumers without projecting snapshot features.
{
const Q=require("../src/model-qualification.cjs"),{load}=require("../scripts/publish-paper-grade-performance.cjs");
const now=Date.parse("2026-12-28T20:00:00Z"),iso=t=>new Date(t).toISOString(),day=86400000,rev=c=>c.repeat(16);
const oldDay="2026-12-16";
function fixture(){
 const base="morning/paper-cal-v1/assessments/",docs={},snaps=[],originals=[],priorEvidence=[];
 const doc=key=>docs[base+key+".json"]??=( {kind:"restricted_morning_paper_settlement_v1",grades:[]});
 for(let d=0;d<12;d++){
  const at=Date.parse(oldDay+"T20:00:00Z")+d*day,asOf=iso(at-7200000),startAt=iso(at+3600000),rd=iso(at-3600000);
  const rows=[],revised=[];
  for(let i=0;i<40;i++){
   const id=d+"_"+i,tier=i<36?"standard":"goblin",higher=i%2===0,
    g={sport:"NBA",platform:"PrizePicks",market:"points",tier,slot:"09",offerId:id,eventId:String(d*3+Math.floor(i/10)),playerId:String(i),
     period:"full",line:12.5,asOf,startAt,officialFinalAt:iso(at+7200000),outcome:higher?"higher":"lower",actual:higher?13:12,
     sides:["Higher","Lower"],sideTiers:{Higher:tier,Lower:tier==="standard"?"standard":"goblin"},baseline:{higher:.5,lower:.5,tie:0},
     context:{arbitrary:Array(20).fill({value:1})},model:"m",probability:{higher:.6,lower:.4,tie:0}};
   if(i===0)Object.assign(g,{outcome:"lower",actual:0,officialFinalAt:undefined,settlement:{reason:"participated_no_stat_recorded",rule:"participated_stat_absent_from_complete_official_final_is_zero",verification:"espn_category_absent_team_total_reconciled",resolvedAt:iso(at+7200000),other:"do-not-retain"}});
   if(i===1)Object.assign(g,{outcome:"pending",actual:undefined,officialFinalAt:undefined});
   if(i===2)Object.assign(g,{outcome:"void"});
   if(i===3)Object.assign(g,{officialFinalAt:startAt});
   if(i===4)Object.assign(g,{line:12,actual:12,outcome:"tie"});
   const x={sport:g.sport,platform:g.platform,market:g.market,tier:g.tier,offerId:id,eventId:g.eventId,playerId:g.playerId,period:g.period,line:g.line,asOf,startAt,offeredSides:g.sides,offeredSideTiers:g.sideTiers,pHigher:{v1:higher&&i!==0?.98:.02,v2:.58,v3:.6,v4:.62,v5:.64}};
   rows.push(x);
   revised.push({...x,pHigher:{v5_pregame:.66},snapshotReadbackAt:rd,v4Archived:.62,v5Inputs:{researchProfile:{rows:9},propLine:{bookCount:2},lineup:{role:"start"},decisionAt:iso(at-120000),injury:.52,opponent:.57,scoreWithout:{opponentDefense:.61},advancedRevision:"v5_multisport_context_v3",advanced:{opponentDefense:.6,positionShadow:.55},abstain:false}});
   const date=iso(at).slice(0,10);
   // One older intraday-only exact grade plus a conflicting copied grade.
   if(i===5&&d===0)doc(date+"-intraday-2330").grades.push(g);
   else if(i===0){
    doc(date).grades.push({...g,outcome:"pending",actual:undefined,settlement:undefined});
    const key=base+"participation/"+date+"-1.json";
    (docs[key]??={kind:"restricted_participation_settlement_v1",grades:[]}).grades.push(g);
   }else if(i!==6)doc(date).grades.push(g);
   if(i===7)doc(date+"-recovery").grades.push({...g,actual:g.actual===13?12:13,outcome:g.outcome==="higher"?"lower":"higher"});
   if(i===8)doc(date+"-recovery").grades.push({...g,slot:"06",officialFinalAt:iso(at+7100000)});
  }
  const snap={key:"base/"+d,kind:"restricted_challenger_pregame_v1",readbackAt:rd,revisions:{v1:rev("1"),v2:rev("2"),v3:rev("3"),v4:rev("4")},v5:{revision:rev("5")},rows};
  const parent={key:"parent/"+d,kind:"restricted_v5_pregame_rescore_v1",clock:iso(at-60000),completedAt:iso(at-1000),readbackAt:iso(at),revisions:{v5_pregame:rev("6")},rows:revised};
  for(const i of [0,11]){
   const row={...rows[i],parentKey:parent.key,parentReadbackAt:parent.readbackAt,parentRevision:rev("6"),parentV5:.66,parentV4:.62,feature:{kind:"nba_observed_personal_fouls_per36",availableAt:iso(at-600000),player:{personalFoulsPer36:2}}};
   priorEvidence.push({row,captureAt:iso(at+1000),completedAt:iso(at+2000),readbackAt:iso(at+3000)});
  }
  originals.push(snap);snaps.push(snap,parent);
 }
 return {snaps,originals,priorEvidence,docs,archive:{read:async k=>docs[k]?Buffer.from(JSON.stringify(docs[k])):null}};
}
test("qualification-only retained grades preserve actual consumer decisions and exact identity/clocks while discarding unused nested payload",async()=>{
 const f=fixture(),phase=[],opts={now:()=>new Date(now),lookbackDays:14,historicalTargets:f.originals.flatMap(s=>s.rows)};
 const full=await load(f.archive,opts),compact=await load(f.archive,{...opts,qualificationOnly:true,phase:(p,x)=>phase.push([p,x])});
 a.deepEqual(compact.sources,full.sources);
 a.equal(compact.rows.length,full.rows.length);a.equal(compact.conflictedRows.length,full.conflictedRows.length);
 a.ok(compact.rows.every(x=>!("context" in x)&&!("probability" in x)&&!("model" in x)));
 a.ok(compact.conflictedRows.every(x=>!("context" in x)));
 a.ok(full.rows.some(x=>x.context));a.ok(phase.some(([p])=>p==="settlement_day_reduced"));
 a.equal(compact.sources.historicalIntraday.recoveredTargets,1);a.equal(compact.sources.participationZeroSettlements,12);
 const zero=compact.rows.find(x=>x.settlement?.reason==="participated_no_stat_recorded");
 a.equal(zero.actual,0);a.equal(zero.settlement.verification,"espn_category_absent_team_total_reconciled");a.ok(zero.settlement.resolvedAt);a.equal(zero.settlement.other,undefined);
 const all=r=>[...r.rows,...r.conflictedRows],g=all(full),c=all(compact);
 const consumers=[
  [r=>Q.evaluate(f.snaps,r,{now}),"qualification"],
  [r=>Q.pairedStandardBands(f.snaps,r),"standard bands"],
  [r=>require("../src/v5-confidence-audit.cjs").audit(f.snaps,r),"confidence"],
  [r=>require("../src/v1-v5-paired-research.cjs").audit(f.originals,r),"paired"],
  [r=>require("../src/offered-side-tier-audit.cjs").audit(f.originals,r),"offered sides"],
  [r=>require("../src/v5-archived-advanced-fit.cjs").audit(f.snaps,r,{now}),"archived advanced"],
  [r=>require("../src/v5-prior-profile-fit-research.cjs").audit(f.priorEvidence,f.snaps,r,{now}),"prior profile"]
 ];
 const before=consumers.map(([audit])=>audit(g));
 consumers.forEach(([audit,label],i)=>a.deepEqual(audit(c),before[i],label));
 // The report also drops the parts of v5Inputs that none of these sections reads.
 const {trimSnapshot}=require("../scripts/report-model-qualification.cjs");f.snaps.forEach(trimSnapshot);
 a.ok(f.snaps.some(s=>s.rows.some(x=>x.v5Inputs?.advanced))&&f.snaps.every(s=>s.rows.every(x=>!("researchProfile" in (x.v5Inputs??{})))));
 consumers.forEach(([audit,label],i)=>a.deepEqual(audit(c),before[i],label+" after trimming"));
 a.ok(Q.evaluate(f.snaps,c,{now}).some(x=>x.qualified));a.ok(require("../src/v5-archived-advanced-fit.cjs").audit(f.snaps,c,{now}).admitted>0);
 a.ok(require("../src/v5-prior-profile-fit-research.cjs").audit(f.priorEvidence,f.snaps,c,{now}).results.length>0);
 await a.rejects(load(f.archive,{...opts,historicalTargets:[],backlogOnly:true,qualificationOnly:true}),/incompatible_grade_projection/);
});
}
test("the qualification projection keeps Underdog's stated payout per side and nothing else of the native offer",async()=>{
 const {load}=require("../scripts/publish-paper-grade-performance.cjs"),doc=g=>({kind:"restricted_morning_paper_settlement_v1",grades:g});
 const priced={nativeOffer:{lineType:"secret-type",selections:[{id:"secret-a",side:"higher",payoutMultiplier:1.4},{id:"secret-b",side:"lower",payoutMultiplier:.72}]}};
 const rows=[row({offerId:"a",...priced}),row({offerId:"b",...priced,outcome:"higher",actual:25}),row({offerId:"c"}),row({offerId:"d",platform:"PrizePicks",...priced})];
 const got=(await load(store({"morning/paper-cal-v1/assessments/2026-12-07.json":doc(rows)}),{now:()=>new Date("2026-12-07T20:00:00Z"),qualificationOnly:true})).rows;
 a.deepEqual(got.map(r=>r.pays),[{higher:1.4,lower:.72},{higher:1.4,lower:.72},null,undefined]);a.equal(got[0].pays,got[1].pays);
 a.equal(got.some(r=>"nativeOffer" in r),false);
});
