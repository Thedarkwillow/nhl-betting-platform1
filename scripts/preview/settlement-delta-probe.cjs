"use strict";
// Temporary, read-only: re-encode two real daily settlement documents as deltas of the previous day and check that the
// completed document is byte-identical to the one stored. Nothing is written to the archive. Counts only.
const {archiveFrom}=require("../morning-board-identity-join.cjs");
const S=require("../../src/settlement-archive.cjs");
const {createHash}=require("node:crypto"),sha=b=>createHash("sha256").update(b).digest("hex");
const B="morning/paper-cal-v1/assessments/",mb=n=>Math.round(n/1e5)/10;
(async()=>{
 const real=archiveFrom(process.env),mem=new Map();
 // Writes stay in memory; everything else is read from the archive.
 const a={putIfAbsent:async(k,b)=>{mem.set(k,b);return true;},read:async(k,o)=>mem.get(k)??real.read(k,o),
  readRange:async(k,s,e)=>{const b=mem.get(k);return b?{bytes:b.subarray(s,Math.min(e+1,b.length)),total:b.length}:real.readRange(k,s,e);}};
 let previous={key:B+"2026-12-22-recovery.json"};previous.got=await S.readSettlement(a,previous.key);
 console.log(JSON.stringify({base:"2026-12-22-recovery",rows:previous.got.doc.grades.length,mb:mb(previous.got.bytes)}));
 for(const [name,opts] of [["2026-12-23",{}],["2026-12-23-recovery",{}],["2026-12-23-recovery",{promoteBytes:1}]]){
  let t=Date.now();
  const key=B+name+".json",stored=await S.readSettlement(real,key);
  // The grader keeps the earlier document's own object for an untouched row; recover that from equal content.
  const by=new Map(previous.got.doc.grades.map(r=>[S.gradeKey(r),r]));let added=0,changed=0;
  const grades=stored.doc.grades.map(r=>{const o=by.get(S.gradeKey(r));if(!o){added++;return r;}if(JSON.stringify(o)===JSON.stringify(r))return o;changed++;return r;});
  const {kind,grades:_,...rest}=stored.doc,delta=S.settlementDocument(grades,rest,previous,opts),bytes=S.settlementBytes(delta);
  mem.delete(key);await S.immutableSettlement(a,key,bytes);
  const got=await S.readSettlement({read:a.read,readRange:a.readRange},key),same=sha(S.settlementBytes(got.doc))===stored.digest;
  console.log(JSON.stringify({document:name,...opts,rows:grades.length,added,changed,storedRows:delta.grades.length,bases:delta.bases?.length??0,fullMb:mb(stored.bytes),deltaMb:mb(bytes.length),identical:same,seconds:Math.round((Date.now()-t)/1000),heapMb:Math.round(process.memoryUsage().heapUsed/1e6)}));
  if(!same)throw Error("not_identical");
  // Chain the next step on the delta just made, as the next day's grade would.
  if(name==="2026-12-23")previous={key,got};
 }
})().catch(e=>{console.error(/^[a-z0-9_]+$/.test(e?.message??"")?e.message:"unclassified");process.exitCode=1;});
