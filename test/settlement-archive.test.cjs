"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const S=require("../src/settlement-archive.cjs");
const {makeArchive}=require("../src/morning-r2-archive.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex");
// Fake archive whose whole-object read refuses anything over `guard` bytes, like the 256 MB guard.
function fake(guard){
 const m=new Map();let ranges=0;
 return {m,get ranges(){return ranges;},
  async putIfAbsent(k,b){if(m.has(k))return false;m.set(k,Buffer.from(b));return true;},
  async read(k,{missingOk=false}={}){const b=m.get(k);if(!b){if(missingOk)return null;throw Error("r2_read_denied");}if(b.length>guard)throw Error("r2_object_too_large");return b;},
  async readRange(k,s,e){const b=m.get(k);if(!b)return null;ranges++;return {bytes:b.subarray(s,Math.min(e+1,b.length)),total:b.length};}};
}
const rows=n=>Array.from({length:n},(_,i)=>({sport:"NBA",offerId:"o"+i,asOf:"2026-12-16T14:00:00Z",outcome:i%3?"higher":"pending",
 note:'brace } [ quote " backslash \\ unicode é '+i,nested:{a:[1,{b:"]}"}],c:null},line:i+0.5}));
const docOf=n=>({kind:S.KIND,grades:rows(n),report:{status:"paper_grading_and_calibration_evaluated",date:"2026-12-16",nested:{x:[1,2]}}});
test("settlementBytes equals JSON.stringify plus newline",()=>{
 for(const n of [0,1,5,4001]){const d=docOf(n);assert.ok(S.settlementBytes(d).equals(Buffer.from(JSON.stringify(d)+"\n")));}
 assert.ok(S.settlementBytes({kind:S.KIND,grades:[]}).equals(Buffer.from(JSON.stringify({kind:S.KIND,grades:[]})+"\n")));
 assert.throws(()=>S.settlementBytes({grades:[],kind:S.KIND}),/invalid_settlement_archive/);
});
test("a document over the whole-read guard is read as ranges with identical result and digest",async()=>{
 const a=fake(1000),d=docOf(300),b=Buffer.from(JSON.stringify(d)+"\n");a.m.set("morning/k.json",b);
 for(const chunk of [1,7,64,997,b.length+5]){
  const got=await S.readSettlement(a,"morning/k.json",{chunk});
  assert.deepEqual(got.doc,d);assert.equal(got.digest,sha(b));assert.equal(got.bytes,b.length);
 }
 assert.ok(a.ranges>0);
 // Small documents keep the whole-object path.
 const small=fake(1e9);small.m.set("morning/k.json",b);const r=await S.readSettlement(small,"morning/k.json");
 assert.deepEqual(r.doc,d);assert.equal(small.ranges,0);
 assert.equal(await S.readSettlement(a,"morning/missing.json"),null);
});
test("ranged reads fail closed on a different layout, truncation, or the hard ceiling",async()=>{
 const a=fake(10);
 a.m.set("morning/a.json",Buffer.from(JSON.stringify({grades:[],kind:S.KIND})+"\n"));
 await assert.rejects(S.readSettlement(a,"morning/a.json",{chunk:4}),/invalid_settlement_archive/);
 const full=Buffer.from(JSON.stringify(docOf(20))+"\n");
 a.m.set("morning/t.json",full.subarray(0,full.length-40));
 await assert.rejects(S.readSettlement(a,"morning/t.json",{chunk:9}),/invalid_settlement_archive|JSON/);
 a.m.set("morning/c.json",full);
 await assert.rejects(S.readSettlement(a,"morning/c.json",{chunk:9,maxBytes:100}),/settlement_archive_too_large/);
 const noRange={read:async()=>{throw Error("r2_object_too_large");}};
 await assert.rejects(S.readSettlement(noRange,"morning/c.json"),/r2_object_too_large/);
});
test("ranged reads accept and reject the same row separators as JSON.parse",async()=>{
 const x='{"offerId":"a","note":"},{ ,, \\"]","n":[1,{"b":2}]}',y='{"offerId":"b"}';
 const layouts={"":true,[x]:true,[x+","+y]:true,[x+","+y+","+x]:true,[x+y]:false,[x+",,"+y]:false,[x+","]:false,[x+","+y+","]:false,[","+x]:false,",":false,[x+","+y+y]:false};
 for(const kind of [S.KIND,S.DELTA_KIND])for(const [grades,valid] of Object.entries(layouts)){
  const text='{"kind":"'+kind+'","grades":['+grades+'],"report":{"x":[1,2]}}\n',raw=Buffer.from(text);
  if(!valid)assert.throws(()=>JSON.parse(text));
  for(const chunk of [1,2,7,31,1000]){
   const parse=()=>{const p=S.makeParser();for(let i=0;i<raw.length;i+=chunk)p.push(raw.subarray(i,i+chunk));return p.end();};
   if(valid)assert.deepEqual(parse(),JSON.parse(text));else assert.throws(parse,/invalid_settlement_archive/,grades+" in chunks of "+chunk);
  }
 }
});
test("immutable settlement write verifies large documents by ranged readback",async()=>{
 const a=fake(50),b=S.settlementBytes(docOf(40));
 assert.equal(await S.immutableSettlement(a,"morning/w.json",b,{wholeMax:50,chunk:33}),sha(b));
 // An existing different object is a mismatch, never an overwrite.
 const other=S.settlementBytes(docOf(41));
 await assert.rejects(S.immutableSettlement(a,"morning/w.json",other,{wholeMax:50,chunk:33}),/immutable_readback_mismatch/);
 const small=fake(1e9);assert.equal(await S.immutableSettlement(small,"morning/s.json",b),sha(b));assert.equal(small.ranges,0);
});
test("archive readRange sends a signed bounded Range and checks the returned length",async()=>{
 const cfg={account:"a".repeat(32),bucket:"bucket-1",access:"A".repeat(20),secret:"s".repeat(20)};let seen;
 const client=async(u,o)=>{seen=o.headers;return {status:206,ok:true,headers:new Map([["content-range","bytes 0-3/10"]]),arrayBuffer:async()=>Buffer.from("abcd")};};
 const ar=makeArchive(cfg,{client});
 const r=await ar.readRange("morning/x.json",0,3);assert.equal(r.total,10);assert.equal(r.bytes.toString(),"abcd");
 assert.equal(seen.range,"bytes=0-3");assert.match(seen.authorization,/SignedHeaders=[^,]*range/);
 await assert.rejects(ar.readRange("morning/x.json",0,64_000_000),/r2_invalid_range/);
 await assert.rejects(ar.readRange("morning/x.json",4,9),/r2_range_mismatch/);
});
test("parallel ranges are parsed in order, whichever arrives first, and fail closed",async()=>{
 const d=docOf(300),b=Buffer.from(JSON.stringify(d)+"\n"),key="morning/p.json";let open=0,most=0;
 const slow={read:async()=>{throw Error("r2_object_too_large");},async readRange(k,s,e){
  most=Math.max(most,++open);await new Promise(r=>setTimeout(r,(s*7919)%5));open--;return {bytes:b.subarray(s,Math.min(e+1,b.length)),total:b.length};}};
 for(const parallel of [1,3,4]){
  most=0;const got=await S.readSettlement(slow,key,{chunk:997,parallel});
  assert.deepEqual(got.doc,d);assert.equal(got.digest,sha(b));assert.equal(most,parallel);
 }
 const failing=f=>({...slow,readRange:async(k,s,e)=>s>=3000&&s<4000?f(s,e):slow.readRange(k,s,e)});
 await assert.rejects(S.readSettlement(failing(()=>{throw Error("r2_transport_failed");}),key,{chunk:997}),/r2_transport_failed/);
 await assert.rejects(S.readSettlement(failing((s,e)=>({bytes:b.subarray(s,e),total:b.length})),key,{chunk:997}),/r2_range_mismatch/);
 await assert.rejects(S.readSettlement(failing((s,e)=>({bytes:b.subarray(s,e+1),total:b.length+1})),key,{chunk:997}),/r2_range_mismatch/);
 await assert.rejects(S.readSettlement(slow,key,{parallel:0}),/settlement_parallel_invalid/);
});
test("rows repeated from the previous large document are reused; changed rows, order and digests are not affected",async()=>{
 const first=docOf(200),second={kind:S.KIND,grades:first.grades.map((r,i)=>i%10?r:{...r,outcome:"lower"}).reverse().concat(rows(3).map(r=>({...r,offerId:"new"+r.offerId}))),report:{date:"later"}};
 const K=d=>"morning/paper-cal-v1/assessments/2026-12-"+d+".json",bytes=[first,second].map(d=>Buffer.from(JSON.stringify(d)+"\n"));
 for(const guard of [1000,1e9]){ // ranged and whole-object reads
  const a=fake(guard);a.m.set(K("16"),bytes[0]);a.m.set(K("17"),bytes[1]);a.m.set(K("17-intraday-0900"),bytes[0]);
  const read=(k,o={})=>S.readSettlement(a,k,{chunk:997,reuseMin:0,...o});
  const x=await read(K("16")),i=await read(K("17-intraday-0900")),y=await read(K("17"));
  assert.deepEqual([x.doc,i.doc,y.doc],[first,first,second]);assert.equal(y.digest,sha(bytes[1]));
  const kept=new Set(x.doc.grades);
  assert.equal(y.doc.grades.filter(r=>kept.has(r)).length,180);assert.equal(i.doc.grades.filter(r=>kept.has(r)).length,0);
 }
 // A document in another layout is still judged by JSON.parse alone, and small documents are parsed directly.
 const a=fake(1e9),pretty=Buffer.from(JSON.stringify(first,null,1));a.m.set(K("18"),pretty);a.m.set(K("19"),Buffer.from("{"));
 assert.deepEqual((await S.readSettlement(a,K("18"),{reuseMin:0})).doc,first);
 await assert.rejects(S.readSettlement(a,K("19"),{reuseMin:0}),SyntaxError);
});
test("releasing the kept rows parses them again and changes no result",async()=>{
 const a=fake(1e9),d=docOf(50),b=Buffer.from(JSON.stringify(d)+"\n"),keys=["2026-12-16","2026-12-17","2026-12-18"].map(x=>"morning/paper-cal-v1/assessments/"+x+".json");
 for(const k of keys)a.m.set(k,b);
 const read=k=>S.readSettlement(a,k,{reuseMin:1}),one=await read(keys[0]),two=await read(keys[1]);
 assert.equal(two.doc.grades[0],one.doc.grades[0]);
 S.releaseRows(a);
 const three=await read(keys[2]);
 assert.notEqual(three.doc.grades[0],one.doc.grades[0]);assert.deepEqual(three,one);
});
