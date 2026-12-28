"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {load}=require("../scripts/publish-paper-grade-performance.cjs");
const {loadPendingFinals}=require("../scripts/report-pending-backlog.cjs");
const {classify,auditExactFinals}=require("../src/pending-backlog.cjs");
const Q=require("../src/model-qualification.cjs");
const now=()=>new Date("2026-12-28T10:00:00Z"),at=now().toISOString(),startAt="2026-12-27T00:00:00Z",asOf="2026-12-26T23:00:00Z";
const row=(id,over={})=>({sport:"NHL",platform:"PrizePicks",offerId:id,slot:"09",market:"sog",period:"full_game",tier:"goblin",eventId:"2026020100",playerId:id,
 startAt,asOf,line:1.5,sides:["Lower"],sideTiers:{Lower:"goblin"},baseline:{higher:.4,lower:.6,tie:0},probability:{higher:.4,lower:.6},extraResearch:{large:"x".repeat(1000)},outcome:"pending",...over});
const dir="morning/paper-cal-v1/assessments/",doc=grades=>({kind:"restricted_morning_paper_settlement_v1",grades});
const arch=docs=>({read:async k=>docs[k]?Buffer.from(JSON.stringify(docs[k])):null});
test("backlog-only terminal index preserves exact pending originals, collisions and source counts",async()=>{
 const p=row("p"),settled=row("settled",{outcome:"higher",actual:2}),first=row("conflict",{outcome:"higher",actual:2});
 const source=()=>arch({[dir+"2026-12-27.json"]:doc([p,settled,first,row("later"),row("cross",{slot:"06",outcome:"tie",actual:1.5})]),
  [dir+"2026-12-26.json"]:doc([row("later",{outcome:"lower",actual:1}),{...first,actual:3},row("cross"),row("tier",{outcome:"void"})])});
 const full=await load(source(),{now,lookbackDays:3}),compact=await load(source(),{now,lookbackDays:3,backlogOnly:true});
 a.deepEqual(compact.sources,full.sources);
 a.deepEqual(compact.rows.filter(r=>r.outcome==="pending"),full.rows.filter(r=>r.outcome==="pending"));
 a.equal(compact.conflictedRows.length,full.conflictedRows.length);
 const k=r=>JSON.stringify([r.sport,r.slot,r.platform,r.offerId,r.asOf]);
 const x=new Map(full.rows.map(r=>[k(r),r]));
 for(const r of compact.rows.filter(Q.terminal)){
  a.equal(Q.conflictingGrades(r,x.get(k(r))),false);
  a.equal(r.extraResearch,undefined);a.equal(r.probability,undefined);
 }
 a.ok(full.rows.find(Q.terminal).extraResearch);
 await a.rejects(load(source(),{now,lookbackDays:3,backlogOnly:true,historicalTargets:[p]}),/backlog_only/);
});
test("sport-scoped no-memo final projection preserves every original grader and missingness diagnostic",()=>{
 const rows=[row("x"),row("other"),row("missing"),row("clock",{startAt:"2026-12-27T01:00:00Z"}),row("mismatch",{market:"assists"}),
  row("offgame"),row("future",{sport:"NBA",startAt:"2026-12-29T00:00:00Z"}),row("same",{eventId:"2026020101"})];
 const final=(id,over={})=>({sport:"NHL",market:"sog",eventId:"2026020100",playerId:id,startAt,availableAt:"2026-12-27T04:00:00Z",value:2,officialFinal:true,...over});
 const finals=[final("x"),final("x",{value:3}),final("other"),final("clock"),final("mismatch"),final("offgame",{eventId:"2026020099"}),final("unrelated"),
  final("same",{eventId:"2026020101"}),final("unrelated2",{eventId:"2026020101",startAt:"2026-12-27T01:00:00Z"}),
  final("x",{value:5,availableAt:"2026-12-29T01:00:00Z"}),final("unrelated3",{eventId:"2026020999"})];
 const calls=[],reduced=loadPendingFinals(rows,at,{readHistory:(root,clock,opts)=>{calls.push(opts);return finals;}});
 a.deepEqual(calls,[{sport:"NHL",retainFiles:false}]);a.ok(reduced.length<finals.length);
 a.deepEqual(classify(rows,reduced,at),classify(rows,finals,at));
 a.deepEqual(auditExactFinals(rows,reduced,at),auditExactFinals(rows,finals,at));
 a.deepEqual(reduced.filter(r=>r.playerId==="x").map(r=>r.value),[2,3]);
 a.deepEqual(loadPendingFinals([rows[6]],at,{readHistory:()=>{throw Error("future");}}),[]);
});
test("terminal projection preserves participation resolution counts and compact cross-slot terminal holds",async()=>{
 const p=row("void"),z=row("zero"),u=row("unverified"),c=row("cross",{slot:"06"}),bad={...row("cross",{slot:"09"}),outcome:"higher",actual:2};
 const primary=doc([p,z,u,c,bad]);
 const part={kind:"restricted_participation_settlement_v1",grades:[
  {...p,outcome:"void",settlement:{rule:"no_participation"}},
  {...z,outcome:"lower",actual:0,settlement:{rule:"participated_stat_absent_from_complete_official_final_is_zero",reason:"participated_no_stat_recorded",verification:"espn_category_absent_team_total_reconciled"}},
  {...u,outcome:"lower",actual:0,settlement:{rule:"zero",reason:"participated_no_stat_recorded",verification:"unverified"}}
 ]};
 const source=()=>arch({[dir+"2026-12-27.json"]:primary,"morning/paper-cal-v1/assessments/participation/2026-12-27-1.json":part});
 const full=await load(source(),{now,lookbackDays:3}),compact=await load(source(),{now,lookbackDays:3,backlogOnly:true});
 a.deepEqual(compact.sources,full.sources);
 a.equal(compact.sources.participationVoids,1);a.equal(compact.sources.participationZeroSettlements,1);
 a.deepEqual(compact.rows.filter(r=>r.outcome==="pending"),[u,c]);
 const fullTerm=full.rows.filter(Q.terminal),small=compact.rows.filter(Q.terminal);
 a.equal(small.length,fullTerm.length);
 for(let i=0;i<small.length;i++)a.equal(Q.conflictingGrades(small[i],fullTerm[i]),false);
 a.ok(JSON.stringify(small).length<JSON.stringify(fullTerm).length/2);
});
test("compact terminal on another slot still blocks exact write preparation without a freeze read",async()=>{
 const {prepare}=require("../src/overdue-exact-grade-recovery.cjs");
 const p=row("same",{startAt:"2026-12-27T22:00:00Z",asOf:"2026-12-27T17:00:00Z"});
 const t={...p,slot:"06",outcome:"higher",actual:2};
 const archive=arch({[dir+"2026-12-27.json"]:doc([p,t])});
 const full=await load(archive,{now,lookbackDays:3}),compact=await load(archive,{now,lookbackDays:3,backlogOnly:true});
 const finals=[{sport:p.sport,market:p.market,eventId:p.eventId,playerId:p.playerId,startAt:p.startAt,availableAt:"2026-12-28T03:00:00Z",officialFinal:true,value:2}];
 for(const loaded of [full,compact]){
  const r=await prepare({read(){throw Error("unexpected_freeze_read");}},{...loaded,finals,now:at,verifyRead:()=>true});
  a.equal(r.count.existing_conflict_or_terminal,1);a.equal(r.recovered.length,0);
 }
});
