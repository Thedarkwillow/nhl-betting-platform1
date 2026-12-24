"use strict";
// Daily settlement documents store only new and changed rows on top of pinned earlier documents, and read back complete.
const {test}=require("node:test"),assert=require("node:assert/strict");
const S=require("../src/settlement-archive.cjs");
const {settle}=require("../scripts/morning-paper-research.cjs");
const {readGrades}=require("../scripts/evaluate-model-challengers.cjs");
const BASE="morning/paper-cal-v1/assessments/",k=(d,r="")=>BASE+"2026-12-"+d+r+".json";
function fake(guard=1e9){
 const m=new Map(),reads=[];
 return {m,reads,guard,async putIfAbsent(key,b){if(m.has(key))return false;m.set(key,Buffer.from(b));return true;},
  async read(key,{missingOk=false}={}){reads.push(key);const b=m.get(key);if(!b){if(missingOk)return null;throw Error("r2_read_denied");}if(b.length>guard)throw Error("r2_object_too_large");return b;},
  async readRange(key,s,e){const b=m.get(key);return b?{bytes:b.subarray(s,Math.min(e+1,b.length)),total:b.length}:null;}};
}
const row=(i,outcome="pending")=>({sport:"NBA",slot:"06",platform:"PrizePicks",offerId:"o"+i,asOf:"2026-12-20T14:00:00Z",outcome,note:'"]}é'+i});
// One grading step as the writer does it: start from the earlier document, resolve some rows, append others.
async function step(a,prevKey,key,{resolve=[],add=[],opts}={}){
 const got=prevKey?await S.readSettlement(a,prevKey):null,rows=[...(got?.doc.grades??[])];
 for(const i of resolve)rows[i]={...rows[i],outcome:"higher"};
 rows.push(...add.map(i=>row(i)));
 const doc=S.settlementDocument(rows,{report:{date:key}},got&&{key:prevKey,got},opts);
 await S.immutableSettlement(a,key,S.settlementBytes(doc),{wholeMax:a.guard});
 return {rows,doc};
}
test("a delta stores only new and changed rows and reads back the complete list in order",async()=>{
 for(const guard of [1e9,200]){
  const a=fake(guard);
  const d1=await step(a,null,k(20),{add:[0,1,2,3,4]});assert.equal(d1.doc.kind,S.KIND);
  const d2=await step(a,k(20),k(21),{resolve:[1],add:[5]});
  assert.equal(d2.doc.kind,S.DELTA_KIND);assert.deepEqual(d2.doc.grades.map(r=>r.offerId),["o1","o5"]);
  // The next day keeps the same base and repeats only what changed since that base.
  const d3=await step(a,k(21),k(22,"-recovery"),{resolve:[0,5],add:[6]});
  assert.deepEqual(d3.doc.bases,d2.doc.bases);assert.deepEqual(d3.doc.grades.map(r=>r.offerId),["o0","o1","o5","o6"]);
  for(const [key,d] of [[k(20),d1],[k(21),d2],[k(22,"-recovery"),d3]]){
   const got=await S.readSettlement(a,key);
   assert.deepEqual(got.doc,{kind:S.KIND,grades:d.rows,report:{date:key}});
  }
 }
});
test("a large delta becomes a base, and the chain still reads back complete",async()=>{
 const a=fake(),opts={promoteBytes:1};let rows;
 await step(a,null,k(20),{add:[0,1,2]});
 for(let d=21;d<=25;d++)({rows}=await step(a,k(d-1),k(d),{resolve:[d-21],add:[d]}));
 const last=JSON.parse(a.m.get(k(25)));assert.equal(last.bases.length,1);
 const b=fake();await step(b,null,k(20),{add:[0,1,2]});
 for(let d=21;d<=25;d++)({rows}=await step(b,k(d-1),k(d),{resolve:[d-21],add:[d],opts}));
 const chained=JSON.parse(b.m.get(k(25)));
 assert.deepEqual(chained.bases.map(x=>x.key),[20,21,22,23,24].map(d=>k(d)));assert.equal(chained.grades.length,2);
 assert.deepEqual((await S.readSettlement(b,k(25))).doc.grades,rows);
 assert.deepEqual((await S.readSettlement(a,k(25))).doc.grades,rows);
});
test("a missing, altered or mismatched base stops the read with an error callers do not skip",async()=>{
 const make=async()=>{const a=fake();await step(a,null,k(20),{add:[0,1]});await step(a,k(20),k(21),{resolve:[0],add:[2]});return a;};
 let a=await make();a.m.delete(k(20));await assert.rejects(S.readSettlement(a,k(21)),/^Error: settlement_base_missing$/);
 a=await make();a.m.set(k(20),S.settlementBytes({kind:S.KIND,grades:[row(0),row(9)]}));
 await assert.rejects(S.readSettlement(a,k(21)),/settlement_base_digest_mismatch/);
 const edit=async f=>{const b=await make(),d=JSON.parse(b.m.get(k(21)));f(d);b.m.set(k(21),Buffer.from(JSON.stringify(d)+"\n"));return b;};
 await assert.rejects(S.readSettlement(await edit(d=>{d.rows=9;}),k(21)),/settlement_delta_row_count_mismatch/);
 await assert.rejects(S.readSettlement(await edit(d=>{d.bases[0].rows=9;}),k(21)),/settlement_base_row_count_mismatch/);
 await assert.rejects(S.readSettlement(await edit(d=>{d.bases=[];}),k(21)),/settlement_delta_bases_invalid/);
 await assert.rejects(S.readSettlement(await edit(d=>{d.bases[0].key="morning/other.json";}),k(21)),/settlement_delta_bases_invalid/);
 await assert.rejects(S.readSettlement(await edit(d=>{d.grades.push(d.grades[0]);}),k(21)),/settlement_delta_duplicate_rows/);
});
test("the writer refuses rows it could not read back and falls back to a complete document on a base with repeats",()=>{
 const base=[row(0),row(1)],got={doc:{grades:base},digest:"a".repeat(64),bytes:1};
 assert.throws(()=>S.settlementDocument([base[1]],{},{key:k(20),got}),/settlement_delta_not_equivalent/);
 assert.throws(()=>S.settlementDocument([base[1],base[0]],{},{key:k(20),got}),/settlement_delta_not_equivalent/);
 const twice={...got,doc:{grades:[base[0],row(0)]}};
 assert.equal(S.settlementDocument([base[0]],{},{key:k(20),got:twice}).kind,S.KIND);
});
test("the daily grader writes deltas, and scoring readers see the same rows as from complete documents",async()=>{
 const o={date:"2026-12-01",slot:"06",sport:"NBA",platform:"PrizePicks",offerId:"p1",market:"points",line:3.5,eventId:"1",playerId:"2",
  asOf:"2026-12-01T14:00:00Z",startAt:"2026-12-02T02:00:00Z",outcome:"pending"};
 const a=fake(),old=[o,{...o,offerId:"p2",outcome:"higher",actual:5}];
 await a.putIfAbsent("morning/paper-cal-v1/assessments/2026-12-01.json",S.settlementBytes({kind:S.KIND,grades:old,report:{}}));
 await settle(a,()=>"2026-12-02T12:00:00Z",{loadHistory:()=>[]});
 await settle(a,()=>"2026-12-02T20:00:00Z",{loadHistory:()=>[]});
 await settle(a,()=>"2026-12-03T12:00:00Z",{loadHistory:()=>[]});
 for(const d of ["2026-12-02","2026-12-02-recovery","2026-12-03"]){
  const raw=JSON.parse(a.m.get(BASE+d+".json"));
  assert.equal(raw.kind,S.DELTA_KIND);assert.equal(raw.grades.length,0);assert.equal(raw.rows,2);assert.equal(raw.report.status,"paper_grading_and_calibration_evaluated");
 }
 const reader={...a};a.reads.length=0;
 const out=await readGrades(reader,Date.parse("2026-12-03T20:00:00Z"),45);
 assert.deepEqual(out.grades,old);assert.equal(out.docs,3);
 // The shared base is downloaded once, not once per document.
 assert.equal(a.reads.filter(x=>x===BASE+"2026-12-01.json").length,1);
});
