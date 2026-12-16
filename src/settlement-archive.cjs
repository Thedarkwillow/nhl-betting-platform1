"use strict";
// Reads and writes restricted paper settlement documents (morning/paper-cal-v1/assessments/*) that may exceed the
// 256 MB whole-object guard of archive.read(). The daily documents retain every earlier grade, so they grow each day
// (2026-12-16 primary: 276.6 MB). A document over the guard is read as bounded byte ranges (32 MB each) and its grades
// array is parsed one row at a time, so no single buffer or string exceeds the guard. The bytes, digest and parsed
// result are identical to a whole-object read. A hard ceiling (SETTLEMENT_MAX_BYTES) still fails closed.
const {createHash}=require("node:crypto");
const KIND="restricted_morning_paper_settlement_v1";
const PREFIX=Buffer.from('{"kind":"'+KIND+'","grades":[');
const WHOLE_READ_MAX=256_000_000,CHUNK=32_000_000,SETTLEMENT_MAX_BYTES=1_500_000_000;
const sha=b=>createHash("sha256").update(b).digest("hex");

// Bytes identical to Buffer.from(JSON.stringify(doc)+"\n") for {kind,grades,...rest}, built row by row so a document
// past the V8 string limit can still be written.
function settlementBytes(doc){
 const keys=Object.keys(doc);
 if(doc?.kind!==KIND||keys[0]!=="kind"||keys[1]!=="grades"||!Array.isArray(doc.grades))throw Error("invalid_settlement_archive");
 const {kind,grades,...rest}=doc,tail=JSON.stringify(rest),parts=[PREFIX];
 let batch=[];
 for(let i=0;i<grades.length;i++){batch.push((i?",":"")+JSON.stringify(grades[i]));if(batch.length===2000){parts.push(Buffer.from(batch.join("")));batch=[];}}
 if(batch.length)parts.push(Buffer.from(batch.join("")));
 parts.push(Buffer.from("]"+(tail==="{}"?"}":","+tail.slice(1))+"\n"));
 return Buffer.concat(parts);
}

// Streaming parser for the exact writer layout: {"kind":KIND,"grades":[row,row,...],...rest}\n
function makeParser(){
 const grades=[],tail=[];let seen=0,prefix=true,depth=0,inStr=false,esc=false,carry=[],started=false,done=false;
 const bad=()=>{throw Error("invalid_settlement_archive");};
 return {
  push(c){
   let i=0;
   if(prefix){
    const need=PREFIX.length-seen,take=Math.min(need,c.length);
    if(!c.subarray(0,take).equals(PREFIX.subarray(seen,seen+take)))bad();
    seen+=take;i=take;if(seen<PREFIX.length)return;prefix=false;
   }
   if(done){tail.push(c.subarray(i));return;}
   let start=started?0:-1;
   for(;i<c.length;i++){
    const b=c[i];
    if(inStr){if(esc)esc=false;else if(b===0x5c)esc=true;else if(b===0x22)inStr=false;continue;}
    if(depth===0){
     if(b===0x7b){depth=1;start=i;started=true;continue;}
     if(b===0x2c&&grades.length)continue;
     if(b===0x5d){done=true;tail.push(c.subarray(i+1));return;}
     bad();
    }
    if(b===0x22)inStr=true;
    else if(b===0x7b||b===0x5b)depth++;
    else if(b===0x7d||b===0x5d){
     depth--;
     if(depth===0){const piece=c.subarray(start,i+1);grades.push(JSON.parse(carry.length?Buffer.concat([...carry,piece]):piece));carry=[];started=false;start=-1;}
    }
   }
   if(started)carry.push(c.subarray(start));
  },
  end(){
   if(prefix||!done||depth!==0||inStr)bad();
   const rest=JSON.parse('{"grades":[]'+Buffer.concat(tail).toString());
   delete rest.grades;
   return {kind:KIND,grades,...rest};
  }
 };
}
async function readRanged(a,key,{maxBytes=SETTLEMENT_MAX_BYTES,chunk=CHUNK}={}){
 if(typeof a.readRange!=="function")throw Error("r2_object_too_large");
 const p=makeParser(),h=createHash("sha256");
 let pos=0,total=null;
 do{
  const r=await a.readRange(key,pos,pos+chunk-1);
  if(!r)return null;
  if(total===null){total=r.total;if(total>maxBytes)throw Error("settlement_archive_too_large");}
  else if(r.total!==total)throw Error("r2_range_mismatch");
  h.update(r.bytes);p.push(r.bytes);pos+=r.bytes.length;
 }while(pos<total);
 return {doc:p.end(),digest:h.digest("hex"),bytes:total};
}
// {doc,digest,bytes} or null when missing. doc is the parsed settlement document; kind and grades are validated.
async function readSettlement(a,key,opts={}){
 let out;
 try{
  const raw=await a.read(key,{missingOk:true});
  if(!raw)return null;
  out={doc:JSON.parse(raw.toString()),digest:sha(raw),bytes:raw.length};
 }catch(e){
  if(e?.message!=="r2_object_too_large")throw e;
  out=await readRanged(a,key,opts);
  if(!out)return null;
 }
 if(out.doc?.kind!==KIND||!Array.isArray(out.doc.grades))throw Error("invalid_settlement_archive");
 return out;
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
module.exports={KIND,readSettlement,immutableSettlement,settlementBytes,makeParser,CHUNK,SETTLEMENT_MAX_BYTES};
