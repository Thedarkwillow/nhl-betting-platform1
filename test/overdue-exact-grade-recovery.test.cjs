"use strict";
const test=require("node:test"),a=require("node:assert/strict"),crypto=require("node:crypto"),{prepare,append,readExactRecoveries,recoveryGuard,protectedWindow}=require("../src/overdue-exact-grade-recovery.cjs");
const t="2026-12-21T19:00:00Z",asOf="2026-12-20T14:00:00Z",start="2026-12-20T20:00:00Z",finalAt="2026-12-21T01:00:00Z";
const row={sport:"NFL",platform:"PrizePicks",slot:"06",offerId:"example",asOf,startAt:start,playerId:"p",eventId:"e",line:9.5,market:"receiving_yards",period:"full_game",tier:"goblin",sides:["Higher"],probability:{higher:.6,lower:.4,tie:0},baseline:{higher:.5,lower:.5,tie:0}};
const final={sport:row.sport,market:row.market,playerId:row.playerId,eventId:row.eventId,startAt:start,availableAt:finalAt,officialFinal:true,value:10};
const hash=b=>crypto.createHash("sha256").update(b).digest("hex"),base="morning/paper-cal-v1/2026-12-20/06/NFL/alltier-scheduled";
function setup(r=row){
 const f={date:"2026-12-20",slot:"06",rows:[r]},fb=Buffer.from(JSON.stringify(f)),digest=hash(fb);
 const m=new Map([[base+"/receipt.json",Buffer.from(JSON.stringify({digest}))],[base+"/frames/"+digest+".json",fb]]);
 return {m,read:async k=>m.get(k)??null};
}
const run=(arc,rows=[{...row,outcome:"pending"}],finals=[final],verifyRead=()=>true,conflictedRows=[])=>prepare(arc,{rows,finals,now:t,verifyRead,conflictedRows});
test("exact original and final, immutable original not altered",async()=>{
 const arc=setup(),x=await run(arc);a.equal(x.recovered.length,1);a.equal(x.recovered[0].outcome,"higher");a.equal(x.recovered[0].actual,10);a.equal(x.proofs.length,1);a.equal(x.count.ready_higher,1);
});
test("conflicting finals, late final, clock, digest and original drift held",async()=>{
 for(const fs of [[final,{...final,value:2}],[{...final,availableAt:"2026-12-22T00:00:00Z"}],[{...final,startAt:"2026-12-20T21:00:00Z"}]])a.equal((await run(setup(),undefined,fs)).recovered.length,0);
 a.equal((await run(setup({...row,line:10.5}))).recovered.length,0);a.equal((await run(setup(),undefined,undefined,()=>false)).recovered.length,0);
 const arc=setup();arc.m.set(base+"/receipt.json",Buffer.from(JSON.stringify({digest:"a".repeat(64)})));a.equal((await run(arc)).count.invalid_original_scope,1);
});
test("existing terminal, qualification collision and conflict quarantine",async()=>{
 for(const others of [[{...row,outcome:"lower",actual:4,officialFinalAt:finalAt}],[{...row,sport:"NHL",outcome:"pending"}]])a.equal((await run(setup(),[{...row,outcome:"pending"},...others])).recovered.length,0);
 a.equal((await run(setup(),undefined,undefined,undefined,[{...row,outcome:"conflict"}])).recovered.length,0);
});
test("official zero, push and verified void use unchanged grade",async()=>{
 a.equal((await run(setup(),undefined,[{...final,value:0}])).recovered[0].actual,0);
 const p={...row,line:10};a.equal((await run(setup(p),[{...p,outcome:"pending"}])).recovered[0].outcome,"tie");
 a.equal((await run(setup(),undefined,[{...final,value:null,disposition:"verified_void"}])).recovered[0].outcome,"void");
});
test("bounded append-only recovery index verified, idempotent and guarded",async()=>{
 const arc=setup();arc.putIfAbsent=async(k,v)=>{if(arc.m.has(k))return false;arc.m.set(k,v);return true;};
 const p=await run(arc),opts={now:t,clock:()=>Date.parse(t)+1000,allowed:async()=>true};
 a.equal((await append(arc,p,{...opts,allowed:async()=>false})).status,"recovery_protected_or_overlap");
 a.equal(arc.m.size,2);
 await a.rejects(append(arc,{...p},opts),/proposal_unverified/);
 const r=await append(arc,p,opts);a.equal(r.status,"exact_overdue_grade_recovery_readback_verified");a.equal(r.rows,1);
 a.equal(arc.m.size,4);a.equal((await readExactRecoveries(arc,"2026-12-21",Date.parse(t))).length,0);a.equal((await readExactRecoveries(arc,"2026-12-21"))[0].doc.grades[0].actual,10);
 a.equal((await append(arc,p,opts)).status,"unchanged_exact_overdue_recovery");a.equal(arc.m.size,4);
 const index=[...arc.m.keys()].find(k=>k.endsWith("exact-overdue/2026-12-21/0.json"));
 arc.m.set(index,Buffer.from("{}"));await a.rejects(readExactRecoveries(arc,"2026-12-21"),/index_invalid/);
});
test("read-only runtime active-grade guard, inclusive Pacific protection and fail closed missing job listing",async()=>{
 const env={GITHUB_REPOSITORY:"Thedarkwillow/nhl-betting-platform1",GITHUB_REF:"refs/heads/main",GITHUB_TOKEN:"fixture",GITHUB_EVENT_NAME:"workflow_run"};
 const client=async()=>({ok:true,json:async()=>({total_count:0,workflow_runs:[]})});
 const g=recoveryGuard({env,client,clock:()=>Date.parse(t)});a.equal(await g(),true);
 for(const iso of ["2026-12-21T13:50:00Z","2026-12-21T15:40:59Z","2026-12-21T16:50:00Z","2026-12-21T18:40:59Z","2026-07-21T12:50:59Z","2026-07-21T17:40:59Z"])a.equal(protectedWindow(Date.parse(iso)),true);
 for(const iso of ["2026-12-21T15:41:00Z","2026-12-21T18:41:00Z"])a.equal(protectedWindow(Date.parse(iso)),false);
 const pending=async()=>({ok:true,json:async()=>({total_count:1,workflow_runs:[{path:".github/workflows/morning-paper-calibration.yml"}]})});
 a.equal(await recoveryGuard({env,client:pending,clock:()=>Date.parse(t)})(),false);
 a.equal(await recoveryGuard({env,client:async()=>({ok:true,json:async()=>({total_count:101,workflow_runs:[]})}),clock:()=>Date.parse(t)})(),false);
 a.equal(await recoveryGuard({env:{...env,GITHUB_TOKEN:""},client,clock:()=>Date.parse(t)})(),false);
 a.equal(await recoveryGuard({env,client,clock:()=>Date.parse("2026-12-21T18:40:59Z")})(),false);
});

test("actual original freeze verifier, immutable chain loader and conflict quarantine",async()=>{
 const {verifyRead}=require("../scripts/morning-paper-research.cjs"),{load}=require("../scripts/publish-paper-grade-performance.cjs");
 const r={...row,model:"recent-weighted-appearance-v1"},pending={...r,outcome:"pending"};
 const frame={kind:"restricted_morning_paper_freeze_v1",model:r.model,date:"2026-12-20",slot:"06",obs:"2026-12-20T14:00:00Z",clock:asOf,rows:[r]};
 const fb=Buffer.from(JSON.stringify(frame)),digest=hash(fb),receipt={kind:"morning_paper_freeze_receipt_v1",digest,readbackAt:"2026-12-20T14:01:00Z",rows:1};
 const m=new Map([[base+"/receipt.json",Buffer.from(JSON.stringify(receipt))],[base+"/frames/"+digest+".json",fb]]);
 const archive={read:async k=>m.get(k)??null,putIfAbsent:async(k,v)=>{if(m.has(k))return false;m.set(k,v);return true;}};
 const assessment="morning/paper-cal-v1/assessments/2026-12-21.json";
 const doc=g=>Buffer.from(JSON.stringify({kind:"restricted_morning_paper_settlement_v1",grades:g}));
 m.set(assessment,doc([pending]));
 a.equal(verifyRead(frame,receipt),true);
 const p=await run(archive,[pending],undefined,verifyRead);
 a.equal(p.recovered.length,1);
 const opts={now:t,clock:()=>Date.parse(t)+1000,allowed:async()=>true};
 a.equal((await append(archive,p,opts)).rows,1);
 const loadOpts={now:()=>new Date(Date.parse(t)+2000),lookbackDays:2};
 const x=await load(archive,loadOpts);
 a.equal(x.rows.length,1);a.equal(x.rows[0].actual,10);a.equal(x.sources.exactOverdueDocuments,1);
 m.set(assessment,doc([{...pending,outcome:"lower",actual:2,officialFinalAt:finalAt}]));
 const conflicting=await load(archive,loadOpts);
 a.equal(conflicting.rows.length,0);a.equal(conflicting.conflictedRows.length,1);
 // A real invalid pregame clock cannot use the same digest to admit a row.
 m.set(base+"/receipt.json",Buffer.from(JSON.stringify({...receipt,readbackAt:start})));
 a.equal((await run(archive,[pending],undefined,verifyRead)).count.invalid_original_scope,1);
});

test("older unscanned intraday events are held separately; no duplicate terminal recovery",async()=>{
 const older={...row,asOf:"2026-12-18T14:00:00Z",startAt:"2026-12-18T20:00:00Z",outcome:"pending"};
 const p=await run(setup(),[older]);
 a.equal(p.recovered.length,0);a.equal(p.count.older_intraday_discovery_required,1);
});

test("guard disallows index publication if capture protection starts after data readback",async()=>{
 const arc=setup();arc.putIfAbsent=async(k,v)=>{if(arc.m.has(k))return false;arc.m.set(k,v);return true;};
 const p=await run(arc);let calls=0;
 const result=await append(arc,p,{now:t,clock:()=>Date.parse(t)+1000,allowed:async()=>++calls<3});
 a.equal(result.status,"recovery_protected_or_overlap");a.equal(result.rows,0);
 a.equal((await readExactRecoveries(arc,"2026-12-21")).length,0);
});

function olderFixture(){
 const r={...row,asOf:"2026-12-18T14:00:00Z",startAt:"2026-12-18T20:00:00Z"};
 const f={...final,startAt:r.startAt,availableAt:"2026-12-19T01:00:00Z"};
 const frame={date:"2026-12-18",slot:"06",rows:[r]},fb=Buffer.from(JSON.stringify(frame)),digest=hash(fb);
 const b="morning/paper-cal-v1/2026-12-18/06/NFL/alltier-scheduled";
 const m=new Map([[b+"/receipt.json",Buffer.from(JSON.stringify({digest}))],[b+"/frames/"+digest+".json",fb]]);
 const reads=new Map();
 const arc={m,reads,read:async k=>{reads.set(k,(reads.get(k)??0)+1);return m.get(k)??null;},
   putIfAbsent:async(k,v)=>{if(m.has(k))return false;m.set(k,v);return true;}};
 const source=(date,slot,grades)=>{const k="morning/paper-cal-v1/assessments/"+date+"-intraday-"+slot+".json";
  m.set(k,Buffer.from(JSON.stringify({kind:"restricted_morning_paper_settlement_v1",grades})));return k;};
 const prepareOlder=(now=t,options={})=>prepare(arc,{rows:[{...r,outcome:"pending"}],finals:[f],now,verifyRead:()=>true,
  historical:{allowed:async()=>true,clock:()=>Date.parse(now),...options}});
 return {r,f,arc,source,prepareOlder};
}
test("older exact recovery requires both closed Pacific days, reuses verified immutable projections and never writes a duplicate grade",async()=>{
 const x=olderFixture(),k=x.source("2026-12-18","0000",[]),j=x.source("2026-12-18","0030",[]);
 const a1=await x.prepareOlder(t,{maxNewDocuments:1});a.equal(a1.recovered.length,0);a.equal(a1.count.older_intraday_discovery_required,1);
 a.equal(a1.count.olderDiscovery.sourceReads,1);a.equal(a1.count.olderDiscovery.completeDates,0);
 const t2="2026-12-21T19:01:00Z",a2=await x.prepareOlder(t2,{maxNewDocuments:1});
 a.equal(a2.recovered.length,0);a.equal(a2.count.olderDiscovery.sourceReads,1);a.equal(a2.count.olderDiscovery.cached,1);
 const t3="2026-12-21T19:02:00Z",a3=await x.prepareOlder(t3,{maxNewDocuments:1});
 a.equal(a3.count.olderDiscovery.cached,2);a.equal(a3.count.olderDiscovery.completeDates,2);
 a.equal(a3.count.olderDiscovery.keysProbed,96);a.equal(a3.recovered.length,1);
 a.equal(x.arc.reads.get(k),1);a.equal(x.arc.reads.get(j),1);
 const o=await append(x.arc,a3,{now:t3,clock:()=>Date.parse(t3)+1000,allowed:async()=>true});
 a.equal(o.status,"exact_overdue_grade_recovery_readback_verified");a.equal(o.rows,1);
});
test("older terminal or conflicting evidence in the final slot blocks append, even when original final is known",async()=>{
 for(const rows of [[{outcome:"higher",actual:10}],[{outcome:"lower",actual:2,line:11.5}]]){
  const x=olderFixture();x.source("2026-12-19","2330",rows.map(r=>({...x.r,...r,officialFinalAt:x.f.availableAt})));
  const p=await x.prepareOlder();a.equal(p.count.olderDiscovery.completeDates,2);a.equal(p.recovered.length,0);a.equal(p.count.existing_conflict_or_terminal,1);
 }
});
test("corrupted projected receipt, denied protected write, and partial source failure never certify older coverage",async()=>{
 const x=olderFixture();x.source("2026-12-18","0000",[]);
 const first=await x.prepareOlder();a.equal(first.recovered.length,1);
 const idx=[...x.arc.m.keys()].find(k=>k.includes("exact-overdue-discovery-v1")&&k.endsWith("receipt.json"));
 x.arc.m.set(idx,Buffer.from("{}"));const bad=await x.prepareOlder("2026-12-21T19:01:00Z");a.equal(bad.recovered.length,0);a.equal(bad.count.olderDiscovery.rejected,1);
 const y=olderFixture();y.source("2026-12-18","0000",[]);
 let calls=0;const denied=await y.prepareOlder(t,{allowed:async()=>++calls===1});a.equal(denied.recovered.length,0);
 a.equal([...y.arc.m.keys()].filter(k=>k.includes("exact-overdue-discovery-v1")).length,0);
 const z=olderFixture(),read=z.arc.read;z.arc.read=async k=>{if(k.endsWith("2026-12-19-intraday-2330.json"))throw Error("source_unavailable");return read(k);};
 const nope=await z.prepareOlder();a.equal(nope.recovered.length,0);a.equal(nope.count.olderDiscovery.rejected,1);
});

test("recovery guard classifies actual admission blockers without leaking request metadata or changing protection",async()=>{
 const env={GITHUB_REPOSITORY:"Thedarkwillow/nhl-betting-platform1",GITHUB_REF:"refs/heads/main",GITHUB_TOKEN:"fixture-never-log",GITHUB_EVENT_NAME:"workflow_run"};
 const safe=()=>Date.parse(t),empty=async()=>({ok:true,json:async()=>({total_count:0,workflow_runs:[]})});
 const run=async(opts,reason,extra={})=>{
  const seen=[],result=await recoveryGuard({env,client:empty,clock:safe,onHold:x=>seen.push(x),...opts})();
  a.equal(result,reason==null);
  a.deepEqual(seen,reason==null?[]:[{status:"exact_overdue_recovery_guard_held",reason,...extra}]);
  a.ok(!JSON.stringify(seen).includes("fixture-never-log"));
 };
 await run({},null);
 await run({env:{...env,GITHUB_TOKEN:""}},"actions_read_token_unavailable");
 await run({env:{...env,GITHUB_REF:"refs/heads/other"}},"repository_or_branch_unverified");
 await run({env:{...env,GITHUB_EVENT_NAME:"push"}},"event_not_admitted");
 await run({clock:()=>Date.parse("2026-12-21T18:40:59Z")},"protected_capture_window");
 await run({client:async()=>({ok:false,status:403})},"actions_listing_http_error",{runStatus:"in_progress",httpStatus:403});
 await run({client:async()=>{throw Error("fixture-never-log");}},"actions_listing_unavailable",{runStatus:"in_progress"});
 await run({client:async()=>({ok:true,json:async()=>null})},"actions_listing_invalid",{runStatus:"in_progress"});
 await run({client:async()=>({ok:true,json:async()=>({total_count:101,workflow_runs:[]})})},"actions_listing_incomplete",{runStatus:"in_progress",totalCount:101,returnedCount:0});
 await run({client:async()=>({ok:true,json:async()=>({total_count:1,workflow_runs:[{}]})})},"actions_listing_identity_unverified",{runStatus:"in_progress"});
 await run({client:async url=>url.endsWith("status=queued")?{ok:true,json:async()=>({total_count:1,workflow_runs:[{path:".github/workflows/morning-paper-calibration.yml"}]})}:empty()},"morning_calibration_overlap",{runStatus:"queued"});
 await run({client:async()=>({ok:true,json:async()=>({total_count:1,workflow_runs:[{workflow_id:434818902}]})})},"morning_calibration_overlap",{runStatus:"in_progress"});
 let calls=0;await run({clock:()=>Date.parse(calls++?"2026-12-21T18:40:00Z":"2026-12-21T16:49:00Z")},"protected_capture_window_after_listing");
});

test("after the document cap, authoritative one-byte 404 probes finish closed dates without reading more large settlements",async()=>{
 const x=olderFixture(),k=x.source("2026-12-18","0000",[]);let probes=0;
 x.arc.readRange=async(key,start,end)=>{a.equal(start,0);a.equal(end,0);probes++;const b=x.arc.m.get(key);return b?{total:b.length,bytes:b.subarray(0,1)}:null;};
 const p=await x.prepareOlder(t,{maxNewDocuments:1});
 a.equal(p.recovered.length,1);a.equal(p.count.olderDiscovery.sourceReads,1);a.equal(p.count.olderDiscovery.completeDates,2);
 a.equal(p.count.olderDiscovery.afterCapMissing,95);a.equal(probes,95);a.equal(x.arc.reads.get(k),1);
 // An existing unscanned document is never interpreted as missing or certified.
 const y=olderFixture();y.source("2026-12-18","0000",[]);const second=y.source("2026-12-18","0030",[]);
 y.arc.readRange=async k=>{const b=y.arc.m.get(k);return b?{total:b.length,bytes:b.subarray(0,1)}:null;};
 const held=await y.prepareOlder(t,{maxNewDocuments:1});
 a.equal(held.recovered.length,0);a.equal(held.count.olderDiscovery.completeDates,1);a.equal(held.count.olderDiscovery.sourceReads,1);
 a.equal(y.arc.reads.get(second),undefined);a.equal(held.count.olderDiscovery.budgetLimited,1);
});
test("presence errors and damaged cache are classified without leaking arbitrary messages or marking complete",async()=>{
 const x=olderFixture();x.source("2026-12-18","0000",[]);x.arc.readRange=async()=>({total:100,bytes:Buffer.alloc(2)});
 const p=await x.prepareOlder(t,{maxNewDocuments:1});a.equal(p.recovered.length,0);a.ok(p.count.olderDiscovery.rejectionReasons.old_discovery_presence_contract>=1);
 const y=olderFixture();const r=y.arc.read;y.arc.read=async k=>{if(k.endsWith("intraday-0000.json"))throw Error("fixture-untrusted-message");return r(k);};
 const held=await y.prepareOlder();a.equal(held.recovered.length,0);a.ok(held.count.olderDiscovery.rejectionReasons.source_or_archive_read_failed>=1);a.ok(!JSON.stringify(held.count).includes("fixture-untrusted-message"));
});

test("guard scopes all five nonterminal status checks to the protected calibration workflow",async()=>{
 const env={GITHUB_REPOSITORY:"Thedarkwillow/nhl-betting-platform1",GITHUB_REF:"refs/heads/main",GITHUB_TOKEN:"fixture",GITHUB_EVENT_NAME:"workflow_run"};
 const calls=[],holds=[],clock=()=>Date.parse(t);
 const check=async client=>recoveryGuard({env,clock,client,onHold:x=>holds.push(x)})();
 a.equal(await check(async url=>{calls.push(url);return {ok:true,json:async()=>({total_count:0,workflow_runs:[]})};}),true);
 a.deepEqual(calls.map(u=>new URL(u).searchParams.get("status")),["in_progress","queued","pending","waiting","requested"]);
 for(const u of calls){const x=new URL(u);a.equal(x.pathname,"/repos/Thedarkwillow/nhl-betting-platform1/actions/workflows/morning-paper-calibration.yml/runs");a.equal(x.searchParams.get("branch"),"main");a.equal(x.searchParams.get("per_page"),"100");}
 a.equal(await check(async()=>({ok:true,json:async()=>({total_count:1,workflow_runs:[{path:".github/workflows/unrelated.yml",workflow_id:123}]})})),false);
 a.equal(holds.at(-1).reason,"actions_listing_identity_unverified");
 a.equal(await check(async()=>({ok:true,json:async()=>({total_count:2,workflow_runs:[{workflow_id:434818902}]})})),false);
 a.equal(holds.at(-1).reason,"actions_listing_incomplete");
 a.equal(await check(async()=>({ok:false,status:404})),false);
 a.equal(holds.at(-1).reason,"actions_listing_http_error");
});
test("a global archive admission hold stops later discovery reads and cannot certify a date",async()=>{
 const x=olderFixture(),first=x.source("2026-12-18","0000",[]),second=x.source("2026-12-19","0000",[]);
 let calls=0;const p=await x.prepareOlder(t,{allowed:async()=>++calls===1});
 a.equal(p.recovered.length,0);a.equal(p.count.olderDiscovery.completeDates,0);
 a.equal(p.count.olderDiscovery.rejectionReasons.old_discovery_admission_held,1);
 a.equal(x.arc.reads.get(first),1);a.equal(x.arc.reads.get(second),undefined);
 a.equal([...x.arc.m.keys()].filter(k=>k.includes("exact-overdue-discovery-v1")).length,0);
});

test("missing exact official finals defer discovery and freeze reads without consuming an archive claim",async()=>{
 const x=olderFixture(),old={...x.r,outcome:"pending"},recent={...row,offerId:"recent",eventId:"recent-event",outcome:"pending"};
 for(const finals of [[],[{...x.f,officialFinal:false}],[{...x.f,availableAt:"2026-12-22T00:00:00Z"}],[{...x.f,eventId:"other"}]]){
  let claims=0;
  const p=await prepare(x.arc,{rows:[old,recent],finals,now:t,verifyRead:()=>true,
   historical:{allowed:async()=>{claims++;return true;},clock:()=>Date.parse(t)}});
  a.equal(p.count.preflight_missing_exact_official_final,2);a.equal(p.recovered.length,0);
  a.equal(p.count.olderDiscovery,undefined);a.equal(claims,0);a.equal(x.arc.reads.size,0);
 }
});
test("missing-final rows do not exhaust the recovery target cap or waive discovery of an eligible older row",async()=>{
 const x=olderFixture(),valid={...x.r,outcome:"pending"},missing={...valid,offerId:"missing",eventId:"missing-event"};
 const p=await prepare(x.arc,{rows:[valid,missing],finals:[x.f],now:t,maxTargets:1,verifyRead:()=>true,
  historical:{allowed:async()=>true,clock:()=>Date.parse(t)}});
 a.equal(p.count.preflight_missing_exact_official_final,1);a.equal(p.count.olderDiscovery.completeDates,2);
 a.equal(p.recovered.length,1);a.equal(p.recovered[0].offerId,valid.offerId);
});

test("high resident memory permits only authoritative absence probes and can finish empty closed dates",async tctx=>{
 const x=olderFixture();let probes=0,reads=0;
 tctx.mock.method(process,"memoryUsage",()=>({rss:5*1024**3}));
 x.arc.readRange=async(key,start,end)=>{a.match(key,/intraday-/);a.equal(start,0);a.equal(end,0);probes++;return null;};
 const p=await x.prepareOlder(t,{read:async()=>{reads++;throw Error("large_read_forbidden");}});
 a.equal(p.count.olderDiscovery.completeDates,2);
 a.equal(p.count.olderDiscovery.keysProbed,96);
 a.equal(p.count.olderDiscovery.afterMemoryGuardMissing,96);
 a.equal(p.count.olderDiscovery.resourceLimited,0);
 a.equal(probes,96);a.equal(reads,0);a.equal(p.recovered.length,1);
});
test("high resident memory does not consume, certify or cache an existing unprobed settlement",async tctx=>{
 const x=olderFixture(),key=x.source("2026-12-18","0030",[]);let reads=0;
 tctx.mock.method(process,"memoryUsage",()=>({rss:5*1024**3}));
 x.arc.readRange=async k=>{const b=x.arc.m.get(k);return b?{total:b.length,bytes:b.subarray(0,1)}:null;};
 const p=await x.prepareOlder(t,{read:async()=>{reads++;throw Error("large_read_forbidden");}});
 a.equal(p.recovered.length,0);a.equal(p.count.olderDiscovery.completeDates,1);
 a.equal(p.count.olderDiscovery.afterMemoryGuardMissing,49);
 a.equal(p.count.olderDiscovery.resourceLimited,1);
 a.deepEqual(p.count.olderDiscovery.resourceReasons,{resident_memory_guard:1});
 a.equal(reads,0);a.equal(x.arc.reads.get(key),undefined);
 a.equal([...x.arc.m.keys()].filter(k=>k.includes("exact-overdue-discovery-v1")).length,0);
});
test("oversized archive and resident memory holds have separate reasons and never count as absent",async()=>{
 const x=olderFixture();
 const p=await x.prepareOlder(t,{read:async()=>{throw Error("settlement_archive_too_large");}});
 a.equal(p.recovered.length,0);a.equal(p.count.olderDiscovery.keysProbed,0);
 a.equal(p.count.olderDiscovery.resourceLimited,2);
 a.deepEqual(p.count.olderDiscovery.resourceReasons,{settlement_archive_too_large:2});
});

test("explicit archive denial globally holds older discovery and never starts another source or freeze read",async tctx=>{
 for(const reason of ["r2_read_denied","r2_write_denied","r2_transport_failed"]){
  const x=olderFixture();
  let reads=0,denied=false,after=0;
  const original=x.arc.read;
  x.arc.read=async k=>{if(denied)after++;return original(k);};
  const p=await prepare(x.arc,{rows:[{...x.r,outcome:"pending"},{...row,outcome:"pending"}],finals:[x.f,final],now:t,verifyRead:()=>true,
   historical:{allowed:async()=>true,clock:()=>Date.parse(t),read:async()=>{reads++;denied=true;throw Error(reason);}}});
  a.equal(reads,1);a.equal(after,0);a.equal(p.recovered.length,0);
  a.equal(p.count.olderDiscovery.rejectionReasons[reason],1);
  a.equal(p.count.archiveAccessHold,reason);
  a.equal(p.count.olderDiscovery.completeDates,0);
  const result=await append(x.arc,p,{now:t,clock:()=>Date.parse(t),allowed:async()=>true});
  a.equal(result.rows,0);a.equal(after,0);
 }
});

test("denied one-byte archive presence probe never tries subsequent dates",async tctx=>{
 const x=olderFixture();let probes=0;
 tctx.mock.method(process,"memoryUsage",()=>({rss:5*1024**3}));
 x.arc.readRange=async()=>{probes++;throw Error("r2_read_denied");};
 const p=await x.prepareOlder();
 a.equal(probes,1);a.equal(p.count.olderDiscovery.keysProbed,0);
 a.equal(p.count.olderDiscovery.completeDates,0);a.equal(p.count.archiveAccessHold,"r2_read_denied");
 a.equal(p.recovered.length,0);
});

test("an explicit archive denial while reading an original freeze stops all further lanes",async()=>{
 const arc=setup();let calls=0;
 arc.read=async()=>{calls++;throw Error("r2_read_denied");};
 const p=await run(arc);
 a.equal(calls,1);a.equal(p.recovered.length,0);a.equal(p.count.archiveAccessHold,"r2_read_denied");
 a.equal((await append(arc,p,{now:t,allowed:async()=>true})).rows,0);a.equal(calls,1);
});

test("a denied initial older admission also holds recent originals without archive reads",async()=>{
 const x=olderFixture();let calls=0;
 const p=await prepare(x.arc,{rows:[{...x.r,outcome:"pending"},{...row,outcome:"pending"}],finals:[x.f,final],now:t,verifyRead:()=>true,
  historical:{allowed:async()=>{calls++;return false;},clock:()=>Date.parse(t)}});
 a.equal(calls,1);a.equal(x.arc.reads.size,0);
 a.equal(p.recovered.length,0);a.equal(p.count.archiveAccessHold,"old_discovery_admission_held");
 a.equal(p.count.older_intraday_discovery_required,1);
});


test("oversized older exact-ready cohorts rotate under the same target bound instead of holding the entire backlog",async()=>{
 const x=olderFixture(),r2={...x.r,offerId:"second-old-offer"};
 const b="morning/paper-cal-v1/2026-12-18/06/NFL/alltier-scheduled";
 const fb=Buffer.from(JSON.stringify({date:"2026-12-18",slot:"06",rows:[x.r,r2]})),digest=hash(fb);
 x.arc.m.set(b+"/receipt.json",Buffer.from(JSON.stringify({digest})));x.arc.m.set(b+"/frames/"+digest+".json",fb);
 const rows=[x.r,r2].map(r=>({...r,outcome:"pending"}));
 const p=async(now,order=rows,extra={})=>prepare(x.arc,{rows:order,finals:[x.f],now,maxTargets:1,verifyRead:()=>true,historical:{allowed:async()=>true,clock:()=>Date.parse(now)},...extra});
 const one=await p(t),again=await p(t,[...rows].reverse());
 const two=await p("2026-12-21T20:00:00Z");
 for(const v of [one,again,two]){
  a.equal(v.count.older_discovery_target_budget_deferred,1);a.equal(v.count.older_intraday_discovery_required,1);
  a.equal(v.count.olderDiscovery.completeDates,2);a.equal(v.recovered.length,1);
 }
 a.deepEqual(one.recovered,again.recovered);
 a.deepEqual(new Set([one.recovered[0].offerId,two.recovered[0].offerId]),new Set([x.r.offerId,r2.offerId]));
 const conflict=await p(t,[...rows,{...one.recovered[0],outcome:"lower",actual:0}]);
 a.equal(conflict.recovered.length,0);a.equal(conflict.count.existing_conflict_or_terminal,1);
});
test("recent exact-ready originals retain the reserved target capacity; older overflow is explicitly deferred",async()=>{
 const x=olderFixture(),recent={...row,eventId:"recent-event"},arc=setup(recent);
 for(const [k,v] of arc.m)x.arc.m.set(k,v);
 const p=await prepare(x.arc,{rows:[{...x.r,outcome:"pending"},{...recent,outcome:"pending"}],
  finals:[x.f,{...final,eventId:recent.eventId}],now:t,maxTargets:1,verifyRead:()=>true,historical:{allowed:async()=>true,clock:()=>Date.parse(t)}});
 a.equal(p.recovered.length,1);a.equal(p.recovered[0].asOf,row.asOf);
 a.equal(p.count.older_discovery_target_budget_deferred,1);a.equal(p.count.older_intraday_discovery_required,1);
 a.equal(p.count.olderDiscovery,undefined);
});
