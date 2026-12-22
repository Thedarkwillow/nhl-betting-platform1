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
