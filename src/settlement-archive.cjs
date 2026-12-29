"use strict";
// Reads and writes restricted paper settlement documents (morning/paper-cal-v1/assessments/*) that may exceed the
// 256 MB whole-object guard of archive.read(). The daily documents retain every earlier grade, so they grow each day
// (2026-12-16 primary: 276.6 MB). A document over the guard is read as bounded byte ranges (32 MB each) and its grades
// array is parsed one row at a time, so no single buffer or string exceeds the guard. The bytes, digest and parsed
// result are identical to a whole-object read. A hard ceiling (SETTLEMENT_MAX_BYTES) still fails closed.
//
// Delta documents (DELTA_KIND): a daily document that repeats every earlier row grows without bound, so the daily grader
// stores only the rows that are new or changed since a fixed list of earlier immutable documents ("bases", each pinned by
// key, SHA-256 and row count). readSettlement() verifies the bases and returns the complete document, with the rows and
// order the full document would have had. The separate kind makes older readers stop instead of using partial rows.
const crypto=require("node:crypto"),{createHash}=crypto;
const KIND="restricted_morning_paper_settlement_v1";
const DELTA_KIND="restricted_morning_paper_settlement_delta_v2";
const PREFIXES=[KIND,DELTA_KIND].map(kind=>({kind,bytes:Buffer.from('{"kind":"'+kind+'","grades":[')}));
const BASE_KEY=/^morning\/paper-cal-v1\/assessments\/\d{4}-\d{2}-\d{2}(-recovery)?\.json$/;
// Once one day's own delta reaches this size it becomes a base itself, so every object stays far below the read limits.
const PROMOTE_BYTES=200_000_000,MAX_BASES=64;
const WHOLE_READ_MAX=256_000_000,CHUNK=32_000_000,PARALLEL=4,SETTLEMENT_MAX_BYTES=1_500_000_000;
const sha=b=>createHash("sha256").update(b).digest("hex");
const rowDigest=typeof crypto.hash==="function"?b=>crypto.hash("sha256",b,"base64"):b=>createHash("sha256").update(b).digest("base64");
const gradeKey=r=>JSON.stringify([r.sport,r.slot,r.platform,r.offerId,r.asOf]);

// Bytes identical to Buffer.from(JSON.stringify(doc)+"\n") for {kind,grades,...rest}, built row by row so a document
// past the V8 string limit can still be written.
function settlementBytes(doc){
 const keys=Object.keys(doc);
 const prefix=PREFIXES.find(p=>p.kind===doc?.kind);
 if(!prefix||keys[0]!=="kind"||keys[1]!=="grades"||!Array.isArray(doc.grades))throw Error("invalid_settlement_archive");
 const {kind,grades,...rest}=doc,tail=JSON.stringify(rest),parts=[prefix.bytes];
 let batch=[];
 for(let i=0;i<grades.length;i++){batch.push((i?",":"")+JSON.stringify(grades[i]));if(batch.length===2000){parts.push(Buffer.from(batch.join("")));batch=[];}}
 if(batch.length)parts.push(Buffer.from(batch.join("")));
 parts.push(Buffer.from("]"+(tail==="{}"?"}":","+tail.slice(1))+"\n"));
 return Buffer.concat(parts);
}

// Streaming parser for the exact writer layout: {"kind":KIND or DELTA_KIND,"grades":[row,row,...],...rest}\n
// `next` is what may follow outside a row, so missing, repeated, leading and trailing commas fail as in JSON.parse.
// A pushed buffer may be reused once push() returns, so whatever is kept past that is copied.
// `known` (row digest -> row) holds rows already parsed from another document: a row with the same bytes is reused instead
// of being parsed again. `rows`, when given, collects this document's rows the same way.
function makeParser({known=null,rows=null}={}){
 const parseRow=piece=>{
  if(!known&&!rows)return JSON.parse(piece);
  const k=rowDigest(piece),row=known?.get(k)??JSON.parse(piece);
  rows?.set(k,row);return row;
 };
 const grades=[],tail=[];let seen=0,prefix=true,kind=null,candidates=PREFIXES,depth=0,inStr=false,esc=false,carry=[],started=false,done=false,next="first";
 const bad=()=>{throw Error("invalid_settlement_archive");};
 return {
  push(c){
   let i=0;
   while(prefix){
    if(i===c.length)return;
    const b=c[i++];candidates=candidates.filter(p=>p.bytes[seen]===b);seen++;
    if(!candidates.length)bad();
    const full=candidates.find(p=>p.bytes.length===seen);if(full){kind=full.kind;prefix=false;}
   }
   if(done){tail.push(Buffer.from(c.subarray(i)));return;}
   let start=started?0:-1;
   for(;i<c.length;i++){
    const b=c[i];
    if(inStr){if(esc)esc=false;else if(b===0x5c)esc=true;else if(b===0x22)inStr=false;continue;}
    if(depth===0){
     if(b===0x7b&&next!=="separator"){depth=1;start=i;started=true;continue;}
     if(b===0x2c&&next==="separator"){next="row";continue;}
     if(b===0x5d&&next!=="row"){done=true;tail.push(Buffer.from(c.subarray(i+1)));return;}
     bad();
    }
    if(b===0x22)inStr=true;
    else if(b===0x7b||b===0x5b)depth++;
    else if(b===0x7d||b===0x5d){
     depth--;
     if(depth===0){const piece=c.subarray(start,i+1);grades.push(parseRow(carry.length?Buffer.concat([...carry,piece]):piece));carry=[];started=false;start=-1;next="separator";}
    }
   }
   if(started)carry.push(Buffer.from(c.subarray(start)));
  },
  end(){
   if(prefix||!done||depth!==0||inStr)bad();
   const rest=JSON.parse('{"grades":[]'+Buffer.concat(tail).toString());
   delete rest.grades;
   return {kind,grades,...rest};
  }
 };
}
// Consecutive documents repeat most rows: Dec 23 and Dec 24 2026 each store over 600 MB, and parsing those rows again took
// three times as long as downloading them. The rows of the last large document are kept per archive handle, separately for
// daily and intraday documents (a day's intraday files would otherwise push out the daily rows). Shared rows are
// read-only, as the base rows below already are. Small documents are parsed directly and never replace the kept rows.
const REUSE_MIN_BYTES=32_000_000;
const lastRows=new WeakMap();
function rowReuse(a,key){
 const slots=lastRows.get(a)??lastRows.set(a,{}).get(a),slot=BASE_KEY.test(key)?"daily":"other",rows=new Map();
 return {parser:()=>makeParser({known:slots[slot],rows}),keep:()=>{slots[slot]=rows;}};
}
// Ranges are requested a few at a time but hashed and parsed strictly in order, so the result does not depend on which
// arrives first. At most `parallel` ranges (32 MB each) are held. The first range is read alone: it gives the size.
async function readRanged(a,key,{maxBytes=SETTLEMENT_MAX_BYTES,chunk=CHUNK,parallel=PARALLEL,range=a.readRange,first=null}={}){
 if(typeof range!=="function")throw Error("r2_object_too_large");
 if(!Number.isInteger(parallel)||parallel<1||parallel>8)throw Error("settlement_parallel_invalid");
 const ahead=[];let next=chunk;
 try{
  const reuse=rowReuse(a,key),p=reuse.parser(),h=createHash("sha256");
  first??=await range(key,0,chunk-1);
  if(!first)return null;
  const total=first.total;if(total>maxBytes)throw Error("settlement_archive_too_large");
  const take=(r,start)=>{
   if(!r)return false;
   try{
    if(r.total!==total||r.bytes.length!==Math.min(chunk,total-start))throw Error("r2_range_mismatch");
    h.update(r.bytes);p.push(r.bytes);return true;
   }finally{r.release?.();}
  };
  take(first,0);
  const fill=()=>{for(;ahead.length<parallel&&next<total;next+=chunk){
   const start=next,read=range(key,start,start+chunk-1);
   read.catch(()=>{}); // A failure is reported when its turn comes; until then it must not count as unhandled.
   ahead.push({start,read});
  }};
  for(fill();ahead.length;fill()){const {start,read}=ahead.shift();if(!take(await read,start))return null;}
  const doc=p.end();reuse.keep();
  return {doc,digest:h.digest("hex"),bytes:total};
 }finally{
  first?.release?.();for(const {read} of ahead)read.then(r=>r?.release?.(),()=>{});
 }
}
// The same result as below through the archive's off-thread ranges: the first range also tells whether the document is
// small enough to be handled as one buffer.
async function readShared(a,key,opts){
 const chunk=opts.chunk??CHUNK,range=a.sharedRange,first=await range(key,0,chunk-1);
 if(!first)return null;
 if(first.total>WHOLE_READ_MAX)return readRanged(a,key,{...opts,range,first});
 const total=first.total,raw=Buffer.allocUnsafe(total),starts=[];
 const put=(r,start)=>{try{
  if(r.total!==total||r.bytes.length!==Math.min(chunk,total-start))throw Error("r2_range_mismatch");
  r.bytes.copy(raw,start);
 }finally{r.release?.();}};
 put(first,0);
 for(let s=chunk;s<total;s+=chunk)starts.push(s);
 const got=await Promise.allSettled(starts.map(async s=>{const r=await range(key,s,s+chunk-1);if(!r)return false;put(r,s);return true;}));
 const failed=got.find(x=>x.status==="rejected");if(failed)throw failed.reason;
 if(got.some(x=>!x.value))return null;
 return {doc:parseWhole(a,key,raw,opts.reuseMin??REUSE_MIN_BYTES),digest:sha(raw),bytes:total};
}
function parseWhole(a,key,raw,min){
 if(raw.length<min)return JSON.parse(raw.toString());
 // Any layout this parser does not accept is left to JSON.parse, which decides alone whether the document is valid.
 try{const reuse=rowReuse(a,key),p=reuse.parser();p.push(raw);const doc=p.end();reuse.keep();return doc;}
 catch{return JSON.parse(raw.toString());}
}
// One stored document exactly as written (a delta is not completed here).
async function readOne(a,key,opts={}){
 let out;
 if(typeof a.sharedRange==="function"){
  out=await readShared(a,key,opts);
  if(!out)return null;
 }else try{
  const raw=await a.read(key,{missingOk:true});
  if(!raw)return null;
  out={doc:parseWhole(a,key,raw,opts.reuseMin??REUSE_MIN_BYTES),digest:sha(raw),bytes:raw.length};
 }catch(e){
  if(e?.message!=="r2_object_too_large")throw e;
  out=await readRanged(a,key,opts);
  if(!out)return null;
 }
 if(![KIND,DELTA_KIND].includes(out.doc?.kind)||!Array.isArray(out.doc.grades))throw Error("invalid_settlement_archive");
 return out;
}
// Rows of `base` with each row of `rows` replacing the one with its key in place, or appended when new.
function overlay(base,rows){
 const by=new Map(base.map(r=>[gradeKey(r),r]));
 if(by.size!==base.length)throw Error("settlement_base_duplicate_rows");
 const n=new Set();
 for(const r of rows){const k=gradeKey(r);if(n.has(k))throw Error("settlement_delta_duplicate_rows");n.add(k);by.set(k,r);}
 return [...by.values()];
}
const sameBases=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
function checkBases(bases){
 if(!Array.isArray(bases)||!bases.length||bases.length>MAX_BASES||new Set(bases.map(b=>b?.key)).size!==bases.length||
  bases.some(b=>!BASE_KEY.test(b?.key??"")||!/^[0-9a-f]{64}$/.test(b.digest??"")||!Number.isSafeInteger(b.rows)||b.rows<0))throw Error("settlement_delta_bases_invalid");
}
// Consecutive documents share their bases, so the last completed list is kept per archive handle. Callers treat rows as
// read-only and keep most of them anyway.
const lastBases=new WeakMap();
async function readBases(a,bases,opts){
 checkBases(bases);
 const cached=lastBases.get(a);if(cached&&sameBases(cached.bases,bases))return cached.rows;
 let rows=null;
 for(let i=0;i<bases.length;i++){
  const b=bases[i],got=await readOne(a,b.key,opts);
  if(!got)throw Error("settlement_base_missing");
  if(got.digest!==b.digest)throw Error("settlement_base_digest_mismatch");
  if(i===0?got.doc.kind!==KIND:got.doc.kind!==DELTA_KIND||!sameBases(got.doc.bases,bases.slice(0,i)))throw Error("settlement_delta_bases_invalid");
  rows=i===0?got.doc.grades:overlay(rows,got.doc.grades);
  if(rows.length!==b.rows)throw Error("settlement_base_row_count_mismatch");
 }
 lastBases.set(a,{bases,rows});
 return rows;
}
// Drops the parsed rows kept for reuse on this archive handle. For a caller that is done with settlement documents but goes
// on using the handle: the kept rows would otherwise stay in memory next to the caller's own copies. Later reads still work.
function releaseRows(a){lastRows.delete(a);lastBases.delete(a);}
// {doc,digest,bytes} or null when missing. doc is the complete settlement document; kind and grades are validated. digest
// and bytes describe the stored object. For a delta document the digest also covers its bases, which are pinned inside it.
async function readSettlement(a,key,opts={}){
 const out=await readOne(a,key,opts);
 if(!out||out.doc.kind===KIND)return out;
 const {kind,grades,bases,rows,...rest}=out.doc,baseRows=await readBases(a,bases,opts),full=overlay(baseRows,grades);
 if(full.length!==rows)throw Error("settlement_delta_row_count_mismatch");
 return {...out,doc:{kind:KIND,grades:full,...rest},delta:{bases,baseRows}};
}
// The document to store for the complete `grades` list, given the earlier document it was started from (previous: key plus
// readSettlement result, or null). Rows that are still the earlier document's own objects are left out. Stores the complete
// list when there is no usable earlier document. Throws rather than returning a document that would not read back the same.
function settlementDocument(grades,rest,previous,{promoteBytes=PROMOTE_BYTES}={}){
 const complete={kind:KIND,grades,...rest};
 if(!previous?.got||!BASE_KEY.test(previous.key))return complete;
 const {key,got}=previous,self={key,digest:got.digest,rows:got.doc.grades.length};
 const promote=!got.delta||got.bytes>=promoteBytes;
 const bases=promote?[...(got.delta?.bases??[]),self]:got.delta.bases,baseRows=promote?got.doc.grades:got.delta.baseRows;
 checkBases(bases);
 const known=new Map(baseRows.map(r=>[gradeKey(r),r]));
 if(known.size!==baseRows.length)return complete;
 const changed=grades.filter(r=>known.get(gradeKey(r))!==r),check=overlay(baseRows,changed);
 if(check.length!==grades.length||check.some((r,i)=>r!==grades[i]))throw Error("settlement_delta_not_equivalent");
 return {kind:DELTA_KIND,grades:changed,bases,rows:grades.length,...rest};
}
// Immutable write with a full readback: whole-object for small documents, ranged byte comparison above the guard.
async function immutableSettlement(a,key,bytes,{wholeMax=WHOLE_READ_MAX,chunk=CHUNK}={}){
 await a.putIfAbsent(key,bytes);
 if(bytes.length<=wholeMax){
  const got=await a.read(key);
  if(!Buffer.isBuffer(got)||!bytes.equals(got))throw Error("immutable_readback_mismatch");
  return sha(bytes);
 }
 if(typeof a.readRange!=="function")throw Error("r2_object_too_large");
 let pos=0;
 while(pos<bytes.length){
  const r=await a.readRange(key,pos,Math.min(pos+chunk,bytes.length)-1);
  if(!r||r.total!==bytes.length||!r.bytes.equals(bytes.subarray(pos,pos+r.bytes.length)))throw Error("immutable_readback_mismatch");
  pos+=r.bytes.length;
 }
 return sha(bytes);
}
module.exports={KIND,DELTA_KIND,gradeKey,settlementDocument,readSettlement,readRanged,immutableSettlement,settlementBytes,releaseRows,makeParser,CHUNK,SETTLEMENT_MAX_BYTES};
