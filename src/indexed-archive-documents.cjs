"use strict";
// Reads one day's numbered index chain (0.json, 1.json, ... up to the first missing number) and the immutable document
// each entry names. A report reads hundreds of these, and one at a time nearly all of the time is spent waiting on the
// network, so a few entries are requested ahead. Entries are still checked, parsed and returned strictly in index order:
// the result, and the first error raised, are those of reading them one by one. Requests past the end of the chain are
// ignored whatever they return.
const {createHash}=require("node:crypto");
const sha=b=>createHash("sha256").update(b).digest("hex");
const PARALLEL=8;
async function readIndexed(a,prefix,{limit=500,parallel=PARALLEL}={}){
 if(!Number.isInteger(parallel)||parallel<1||parallel>16)throw Error("indexed_parallel_invalid");
 const entry=async i=>{
  const index=await a.read(prefix+i+".json",{missingOk:true});if(!index)return null;
  const x=JSON.parse(index);return {x,bytes:await a.read(x.key,{missingOk:true})};
 };
 const out=[],ahead=[];let next=0;
 const fill=()=>{for(;ahead.length<parallel&&next<limit;next++){
  const read=entry(next);read.catch(()=>{}); // Reported when its turn comes; until then it must not count as unhandled.
  ahead.push(read);
 }};
 for(fill();ahead.length;fill()){
  const got=await ahead.shift();if(!got)break;
  if(got.bytes&&sha(got.bytes)===got.x.digest)out.push({x:got.x,doc:JSON.parse(got.bytes)});
 }
 return out;
}
module.exports={readIndexed,PARALLEL};
