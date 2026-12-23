"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {frame,grade,fit,evaluate,organize,hash}=require("../src/morning-paper-calibration.cjs");
const {storeFrame,verifyRead,settle,gradeCoverage,existingFreezeCounts}=require("../scripts/morning-paper-research.cjs");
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
 a.equal(first.dailyCoverage.scopes.length,14*2*3*6);
 a.ok(first.dailyCoverage.unsupportedSports.some(s=>s.sport==="CS2"&&s.frozenRows===null));
 const primary=map.get("morning/paper-cal-v1/assessments/2026-12-01.json");
 const final={...o,value:5,availableAt:"2026-11-29T22:00Z",officialFinal:true};
 const second=await settle(archive,()=>late,{loadHistory:()=>[final]});
 a.equal(second.assessment,"recovery");a.equal(scope(second).outcomes.higher,1);
 a.equal(map.get("morning/paper-cal-v1/assessments/2026-12-01.json"),primary);
 const third=await settle(archive,()=>"2026-12-02T19:00:00Z",{loadHistory:()=>[{...final,value:1}]});
 a.equal(scope(third).outcomes.higher,1);
 // The next day reads the recovery alone, which already holds everything the primary resolved.
 const reads=[],spy={...archive,read:async k=>{reads.push(k);return map.get(k);}};
 map.delete("morning/paper-cal-v1/assessments/2026-12-02.json");
 const again=await settle(spy,()=>"2026-12-02T19:00:00Z",{loadHistory:()=>[{...final,value:1}]});
 a.deepEqual(again,third);
 a.ok(reads.includes("morning/paper-cal-v1/assessments/2026-12-01-recovery.json"));
 a.ok(!reads.includes("morning/paper-cal-v1/assessments/2026-12-01.json"));
 // Without a recovery the primary is used.
 map.delete("morning/paper-cal-v1/assessments/2026-12-02.json");map.delete("morning/paper-cal-v1/assessments/2026-12-01-recovery.json");
 reads.length=0;await settle(spy,()=>"2026-12-02T19:00:00Z",{loadHistory:()=>[]});
 a.ok(reads.includes("morning/paper-cal-v1/assessments/2026-12-01.json"));
});

test("direction diagnostic uses only the immutable probability mass and offered side",()=>{
 const {directionalDiagnostics}=require("../scripts/morning-paper-research.cjs");
 const row={tier:"standard",sides:["Higher","Lower"],probability:{higher:.65,lower:.3,tie:.05}};
 const r=directionalDiagnostics(["higher","lower","tie","void","pending"].map(outcome=>({...row,outcome})).concat([
 {...row,outcome:"higher",probability:{higher:.5,lower:.5,tie:0}},
 {...row,outcome:"higher",sides:["Lower"]},
 {...row,outcome:"higher",probability:{higher:.9,lower:.9,tie:0}},
 {...row,tier:"goblin",outcome:"higher",sides:["Higher"]}
 ]));
 a.deepEqual(r.standard,{rows:8,correct:1,incorrect:1,push:1,void:1,pending:1,noDirection:3,decided:2,hitRate:.5});
 a.equal(r.goblin.correct,1);
 a.equal(directionalDiagnostics([{...row,outcome:"pending"}]).standard.hitRate,null);
});
test("workflow admits successful external dispatch archive wakes but not untrusted events or deployment pushes",()=>{
 const yaml=require("node:fs").readFileSync(require("node:path").join(__dirname,"../.github/workflows/morning-paper-calibration.yml"),"utf8");
 a.match(yaml,/head_branch == 'main' && github.event.workflow_run.conclusion == 'success' && \(github.event.workflow_run.event == 'schedule' \|\| github.event.workflow_run.event == 'workflow_dispatch' \|\| \(github.event.workflow_run.event == 'push' && \(github.event.workflow_run.name == 'Independent traditional history coverage and model validation' \|\| github.event.workflow_run.name == 'Public NFL native history and ID evidence'\)\)\)/);
 // A push-started finals ingestion may only wake read-only intraday grading, never a freeze.
 a.match(yaml,/PAPER_UPSTREAM_NAME" == 'Independent traditional history coverage and model validation' \|\| "\$PAPER_UPSTREAM_NAME" == 'Public NFL native history and ID evidence' \]\]; then mode=grade-intraday/);
 a.match(yaml,/github.event_name != 'pull_request' && github.event_name != 'push'/);
 a.match(yaml,/cron: '19 14 \* \* \*'/);
 a.match(yaml,/cron: '19 17 \* \* \*'/);
});
test("alternate tier mode freezes Goblin, Demon and one-sided offers separately, never Standard",()=>{
 const h=historic(),alt={...options,tierMode:"alternate"};
 const goblin={...o,offerId:"g1",tier:"goblin",sides:["Higher"],line:2.5},demon={...o,offerId:"d1",tier:"demon",sides:["Higher"],line:6.5},
  std={...o,offerId:"s1"},variant={...o,platform:"Underdog",offerId:"u1",tier:"native_variant",sides:["Lower"],line:3.5};
 const f=frame([goblin,demon,std,variant],h,alt);
 a.deepEqual(f.rows.map(r=>r.offerId).sort(),["d1","g1","u1"]);
 a.equal(f.tierMode,"alternate");
 a.ok(f.rows.every(r=>r.sides.length===1&&r.probability&&r.baseline));
 // The same offers under the default mode freeze only Standard two-sided rows.
 const g=frame([goblin,demon,std,variant],h,options);
 a.deepEqual(g.rows.map(r=>r.offerId),["s1"]);
 a.equal(g.tierMode,"standard");
 // Different original offer IDs at one threshold stay distinct; an identical ID is a duplicate.
 const two=frame([goblin,{...goblin,offerId:"g2",tier:"demon"},{...goblin}],h,alt);
 a.deepEqual(two.rows.map(r=>r.offerId).sort(),["g1","g2"]);
 // Invalid or contradictory side lists are rejected.
 a.equal(frame([{...goblin,sides:["Higher","Higher"]},{...goblin,offerId:"x",sides:["Over"]},{...goblin,offerId:"y",sides:[]}],h,alt).rows.length,0);
 a.throws(()=>frame([goblin],h,{...options,tierMode:"mystery"}),/invalid_tier_mode/);
});

test("intraday grading resolves a finished same-day event once per half hour, leaves the freeze untouched, and never fits calibration",async()=>{
 const {settleIntraday}=require("../scripts/morning-paper-research.cjs");
 const map=new Map(),archive={putIfAbsent:async(k,b)=>{if(map.has(k))return false;map.set(k,b);return true;},read:async k=>map.get(k)};
 const f=frame([o],historic(),options);
 await storeFrame(archive,"morning/paper-cal-v1/2026-11-29/09/NFL/scheduled",f,()=>clock);
 const freezeBytes=new Map([...map]);
 const final={...o,value:5,availableAt:"2026-11-29T22:00Z",officialFinal:true};
 const pending=await settleIntraday(archive,()=>"2026-11-29T20:00:00Z",{loadHistory:()=>[]});
 a.equal(pending.grades.resolved,0);a.equal(pending.grades.pending,1);a.equal(pending.calibrationFitted,false);
 const done=await settleIntraday(archive,()=>"2026-11-29T22:30:00Z",{loadHistory:()=>[final]});
 a.equal(done.grades.resolved,1);a.equal(done.frozenPredictionsModified,false);
 const again=await settleIntraday(archive,()=>"2026-11-29T22:45:00Z",{loadHistory:()=>[{...final,value:1}]});
 a.equal(again.grades.resolved,1,"same-half-hour assessment is immutable and reused");
 for(const [k,v] of freezeBytes)a.equal(map.get(k),v);
 a.ok([...map.keys()].some(k=>/assessments\/2026-11-29-intraday-1430\.json$/.test(k)));
 a.ok(![...map.keys()].some(k=>k.includes("/fits/")));
});
test("intraday grading after midnight resolves yesterday's late finals once, and readers never count a settlement twice",async()=>{
 const {settleIntraday}=require("../scripts/morning-paper-research.cjs");
 const {load}=require("../scripts/publish-paper-grade-performance.cjs");
 const map=new Map(),archive={putIfAbsent:async(k,b)=>{if(map.has(k))return false;map.set(k,b);return true;},read:async k=>map.get(k)};
 await storeFrame(archive,"morning/paper-cal-v1/2026-11-29/09/NFL/scheduled",frame([o],historic(),options),()=>clock);
 const freezeBytes=new Map([...map]);
 const final={...o,value:5,availableAt:"2026-11-30T07:30Z",officialFinal:true};
 // 02:30 and 03:00 Pacific on Nov 30, after the 02 PT finals pass archived the Nov 29 late game.
 const first=await settleIntraday(archive,()=>"2026-11-30T10:30:00Z",{loadHistory:()=>[final]});
 a.deepEqual(first.freezeDates,["2026-11-30","2026-11-29"]);
 a.equal(first.grades.resolved,1);a.equal(first.frozenPredictionsModified,false);a.equal(first.calibrationFitted,false);
 const later=await settleIntraday(archive,()=>"2026-11-30T11:00:00Z",{loadHistory:()=>[{...final,value:1}]});
 a.equal(later.grades.resolved,1);
 a.ok(map.has("morning/paper-cal-v1/assessments/2026-11-30-intraday-0230.json"));
 a.ok(map.has("morning/paper-cal-v1/assessments/2026-11-30-intraday-0300.json"));
 for(const [k,v] of freezeBytes)a.equal(map.get(k),v);
 a.ok(![...map.keys()].some(k=>k.includes("/fits/")));
 const {rows,conflictedRows}=await load({read:async k=>map.get(k)},{now:()=>new Date("2026-11-30T11:05:00Z"),lookbackDays:1});
 a.equal(rows.length,0,"conflicting terminal evidence is never silently selected");
 a.equal(conflictedRows.length,1,"one exact offer identity is quarantined");
 a.equal(conflictedRows[0].outcome,"conflict");
});
test("grading diagnostics flag frozen event ids outside the official finals namespaces",()=>{
 const {gradeDiagnostics}=require("../scripts/morning-paper-research.cjs");
 const rows=[{sport:"NFL",eventId:"2026_13_DET_ATL"},{sport:"NFL",eventId:"401772945"},{sport:"NHL",eventId:"2026020411"},
  {sport:"NBA",eventId:"0022600321"},{sport:"NBA",eventId:"22600321"},{sport:"NBA",eventId:"401810001"}].map(r=>({...r,market:"x",playerId:"1"}));
 const g=gradeDiagnostics({rows},[],"2026-12-06T23:00:00Z");
 a.equal(g.rows,6);a.equal(g.eventIdOutsideFinalsNamespace,2);a.equal(g.noFinalForEvent,6);
});
test("missing player-market rows in a final game are split by cause, never graded",()=>{
 const {gradeDiagnostics}=require("../scripts/morning-paper-research.cjs");
 const f={sport:"NFL",officialFinal:true,startAt:"2026-12-06T18:00:00Z",availableAt:"2026-12-07T01:00:00Z",value:3};
 const finals=[{...f,market:"receptions",eventId:"2026_14_A_B",playerId:"p1"},{...f,market:"receptions",eventId:"2026_13_A_C",playerId:"p2"}];
 const rows=[{sport:"NFL",market:"rushing_yards",eventId:"2026_14_A_B",playerId:"p1"},{sport:"NFL",market:"receptions",eventId:"2026_14_A_B",playerId:"p2"},{sport:"NFL",market:"receptions",eventId:"2026_14_A_B",playerId:"p9"}];
 const g=gradeDiagnostics({rows},finals,"2026-12-07T02:00:00Z");
 a.equal(g.eventFinalButNoPlayerMarket,3);a.equal(g.resolvable,0);
 a.deepEqual(g.missingStat,{playerHasOtherStatsInGame:1,playerNoStatsInGameButSeenInOtherGames:1,playerIdNeverSeenInFinals:1,byMarket:{rushing_yards:1,receptions:2}});
});
test("lane diagnostics merge nested counts",()=>{
 const {mergeCounts}=require("../scripts/morning-paper-research.cjs");
 const x=mergeCounts(mergeCounts({},{rows:2,missingStat:{a:1,byMarket:{r:1}}}),{rows:3,missingStat:{a:2,byMarket:{r:1,s:4}}});
 a.deepEqual(x,{rows:5,missingStat:{a:3,byMarket:{r:2,s:4}}});
});
test("diagnose mode is read-only and returns per-cohort causes",async()=>{
 const {diagnosePending}=require("../scripts/morning-paper-research.cjs");
 const writes=[];const arc={read:async()=>null,putIfAbsent:async(k)=>{writes.push(k);return true;}};
 const r=await diagnosePending(arc,()=>"2026-12-07T20:00:00.000Z",{loadHistory:()=>[]});
 a.equal(r.mode,"diagnose");a.deepEqual(r.byCohort,{});a.deepEqual(writes,[]);
 a.match(require("node:fs").readFileSync(".github/workflows/morning-paper-calibration.yml","utf8"),/options: \[grade, freeze, grade-intraday, diagnose\]/);
});
test("Cloudflare in-hour calibration freeze dispatch: malformed or out-of-slot external requests fail closed",async()=>{
 const {makeFreeze}=require("../scripts/morning-paper-research.cjs");
 const R=require("../scripts/public-morning-readiness.cjs");
 const base={GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_RUN_ATTEMPT:"1",GITHUB_RUN_ID:"123"};
 const at="2026-12-17T14:25:30.000Z";// 06:25 PST
 const ok={...base,EXTERNAL_MORNING_DATE:"2026-12-17",EXTERNAL_MORNING_SLOT:"06",EXTERNAL_MORNING_ATTEMPT:"25"};
 a.equal(R.externalMorningTrigger(ok,Date.parse(at),[25,35]).mode,"external_in_hour_dispatch");
 const noArchive={read:async()=>{throw Error("archive must not be touched");},putIfAbsent:async()=>{throw Error("archive must not be touched");}};
 for(const env of [{...ok,EXTERNAL_MORNING_SLOT:"09"},{...ok,EXTERNAL_MORNING_ATTEMPT:"19"},{...ok,EXTERNAL_MORNING_DATE:"2026-12-16"},{...ok,GITHUB_RUN_ATTEMPT:"2"}]){
  const r=await makeFreeze(noArchive,env,()=>at);
  a.equal(r.status,"not_in_authorized_capture_window");a.equal(r.triggerIdentification,"external_request_rejected");
 }
});

test("a later wake for an already frozen slot reports the frozen counts from the summary or the verified frame",async()=>{
 const f=frame([o],historic(),options),map=new Map(),arch={putIfAbsent:async(k,b)=>{if(map.has(k))return false;map.set(k,b);return true;},read:async k=>map.get(k)};
 const stored=await storeFrame(arch,"slot",f,()=>clock);
 a.equal(stored.summaryStatus,"summary_retained");
 const before=map.get("slot/frames/"+stored.digest+".json");
 const viaSummary=await existingFreezeCounts(arch,"slot");
 a.equal(viaSummary.countsSource,"immutable_summary");a.equal(viaSummary.frozenRows,1);
 a.deepEqual(viaSummary.byMarket,stored.byMarket);a.equal(viaSummary.digest,stored.digest);
 map.delete("slot/summary.json");
 const viaFrame=await existingFreezeCounts(arch,"slot");
 a.equal(viaFrame.countsSource,"verified_frame_readback");a.deepEqual(viaFrame.byMarket,stored.byMarket);a.equal(viaFrame.holds,null);
 a.equal(map.get("slot/frames/"+stored.digest+".json"),before);
 map.set("slot/summary.json",Buffer.from(JSON.stringify({kind:"morning_paper_freeze_summary_v1",digest:"0".repeat(64),rows:1,frozenRows:99})));
 a.equal((await existingFreezeCounts(arch,"slot")).countsSource,"verified_frame_readback");
 a.equal((await existingFreezeCounts(arch,"missing")).countsSource,"no_receipt");
 map.set("bad/receipt.json",Buffer.from("{}"));
 a.equal((await existingFreezeCounts(arch,"bad")).countsSource,"unverified_readback");
});

test("finals lookup gives grade() the same answer as the full finals list, including conflicts and duplicates",()=>{
 const {finalsLookup,gradeDiagnostics}=require("../scripts/morning-paper-research.cjs"),{grade}=require("../src/morning-paper-calibration.cjs");
 const v=(playerId,value,extra={})=>({sport:"NHL",market:"sog",eventId:"e1",playerId,startAt:"2026-12-01T20:00:00Z",availableAt:"2026-12-01T23:00:00Z",value,officialFinal:true,...extra});
 const finals=[v("one",3),v("dup",2),v("dup",2,{availableAt:"2026-12-01T22:30:00Z"}),v("conflict",1),v("conflict",4),v("late",1,{availableAt:"2026-12-03T00:00:00Z"}),
  v("void",null,{disposition:"verified_void"}),v("other",5,{eventId:"e2"}),{...v("one",9),market:"points"}];
 const row=playerId=>({sport:"NHL",market:"sog",eventId:"e1",playerId,startAt:"2026-12-01T20:00:00Z",asOf:"2026-12-01T17:00:00Z",line:2.5});
 const f={rows:["one","dup","conflict","late","void","other","missing","one"].map(row)},now="2026-12-02T00:00:00Z",pick=finalsLookup(finals)(f);
 a.deepEqual(grade(f,pick,now),grade(f,finals,now));
 a.deepEqual(grade(f,finals,now).map(r=>r.outcome),["higher","lower","pending","pending","void","pending","pending","higher"]);
 a.equal(pick.length,7);a.deepEqual(finalsLookup(finals)(null),[]);
 a.equal(gradeDiagnostics(f,finals,now).rows,8);
});
test("the daily grade has its own time limit and freezes keep ten minutes",()=>{
 const wf=require("node:fs").readFileSync(require.resolve("../.github/workflows/morning-paper-calibration.yml"),"utf8");
 a.match(wf,/timeout-minutes: \$\{\{ .*'50 11 \* \* \*'.*'50 19 \* \* \*'.*\(inputs\.mode \|\| 'grade'\) == 'grade'\)\) && 45 \|\| 10 \}\}/);
 a.match(wf,/group: morning-paper-calibration-.*inputs\.mode/);
});
