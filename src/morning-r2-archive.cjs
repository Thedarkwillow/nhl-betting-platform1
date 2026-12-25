"use strict";
const {createHash,createHmac}=require("node:crypto");
const hash=x=>createHash("sha256").update(x).digest("hex");
const hmac=(k,x)=>createHmac("sha256",k).update(x).digest();
const nativeFetch=globalThis.fetch,systemClock=()=>new Date();
const cleanKey=key=>typeof key==="string"&&/^(morning|morning-claims|morning-probes)\/[A-Za-z0-9/._-]+$/.test(key)&&
 !key.split("/").some(p=>!p||p==="."||p==="..");
function makeArchive(config,{client=fetch,clock=systemClock}={}){
 const {account,bucket,access,secret}=config;
 if(!/^[a-f0-9]{32}$/.test(account??"")||!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket??"")||
  !/^[A-Za-z0-9]{12,128}$/.test(access??"")||typeof secret!=="string"||secret.length<16)throw Error("r2_configuration_missing");
 const host=account+".r2.cloudflarestorage.com";
 // One attempt covers the response body too, so a fixed 25 s fails a large download on a slow runner every time
 // (grade run 51404309257 lost 34 minutes that way). Expected download bytes add one second per MB.
 const downloadMs=n=>Number.isFinite(n)&&n>0?Math.floor(Math.min(n,256_000_000)/1e6)*1000:0;
 async function request(method,key,bytes,extra={},moreMs=0){
  // Existing authorized esports final manifest is outside the morning namespace.
  // Permit the exact read-only keys; do not broaden write access.
  const esportsFinalRead=method==="GET"&&typeof key==="string"&&/^esports\/authorized-finals\/v1\/(?:latest\.json|batches\/[a-f0-9]{64}\.json)$/.test(key);
  if(!cleanKey(key)&&!esportsFinalRead)throw Error("r2_invalid_key");
  const path="/"+bucket+"/"+key;
  const stamp=clock().toISOString().replace(/[:-]|\.\d{3}/g,"");
  const date=stamp.slice(0,8), scope=date+"/auto/s3/aws4_request";
  const content=hash(bytes??"");
  const headers={host,"x-amz-content-sha256":content,"x-amz-date":stamp,...extra};
  if(method==="PUT"){headers["if-none-match"]="*";headers["content-type"]="application/json";}
  const names=Object.keys(headers).sort(), signed=names.join(";");
  const canonical=[method,path,"",names.map(n=>n+":"+headers[n]+"\n").join(""),signed,content].join("\n");
  const key1=hmac("AWS4"+secret,date), key2=hmac(key1,"auto"), key3=hmac(key2,"s3"), key4=hmac(key3,"aws4_request");
  const sig=hmac(key4,["AWS4-HMAC-SHA256",stamp,scope,hash(canonical)].join("\n")).toString("hex");
  headers.authorization="AWS4-HMAC-SHA256 Credential="+access+"/"+scope+", SignedHeaders="+signed+", Signature="+sig;
  // Daily settlement documents are several hundred MB. Large uploads get one more second per 4 MB; the rest keep 25 s.
  const limit=25000+(method==="PUT"?Math.floor((bytes?.length??0)/4e6)*1000:0)+moreMs;
  try{return await client("https://"+host+path,{method,headers,body:bytes,redirect:"error",signal:AbortSignal.timeout(limit)});}
  catch{throw Error("r2_transport_failed");}
 }
 // Bounded retry for transport errors, 429 and 5xx. Safe for both methods: GET is idempotent, and PUT carries
 // If-None-Match:*, so a retry after an unseen success returns 412 (putIfAbsent -> false) and callers that need
 // the bytes verify them by readback. Each attempt is signed afresh.
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 async function requestWithRetry(method,key,bytes,attempts=3,extra={},moreMs=0){
  let last;
  for(let i=0;i<attempts;i++){
   try{const r=await request(method,key,bytes,extra,moreMs);if(r.status===429||r.status>=500){last=r;if(i<attempts-1){await sleep(400*2**i);continue;}return r;}return r;}
   catch(e){if(e.message!=="r2_transport_failed")throw e;last=e;if(i<attempts-1){await sleep(400*2**i);continue;}throw e;}
  }
  if(last instanceof Error)throw last;return last;
 }
 // The body of a large GET can still drop mid-stream after the headers arrived (undici reports
 // TypeError "terminated"; run 49996112940 lost a whole V4 report that way). Retry the whole GET a bounded
 // number of times when reading the body fails; status checks and size guards are unchanged. A retry after a lost
 // body allows for the size the server announced; a range knows its size from the start.
 async function getWithBodyRetry(key,extra,check,expected=0,attempts=3){
  for(let i=0;;i++){
   const r=await requestWithRetry("GET",key,undefined,3,extra,downloadMs(expected));
   const c=await check(r);if("done" in c)return c.done;
   let b;
   try{b=Buffer.from(await r.arrayBuffer());}
   catch{expected=Math.max(expected,Number(r.headers.get("content-length"))||0);if(i<attempts-1){await sleep(400*2**i);continue;}throw Error("r2_transport_failed");}
   return c.body(b);
  }
 }
 const archive={
  async putIfAbsent(key,bytes){
   const r=await requestWithRetry("PUT",key,bytes);
   if(r.status===412||r.status===409)return false;
   if(!r.ok)throw Error("r2_write_denied");
   return true;
  },
  async read(key,{missingOk=false}={}){
   return getWithBodyRetry(key,{},async r=>{
    if(missingOk&&r.status===404)return {done:null};
    if(!r.ok)throw Error("r2_read_denied");
    if(Number(r.headers.get("content-length"))>256_000_000)throw Error("r2_object_too_large");
    return {body:b=>{if(b.length>256_000_000)throw Error("r2_object_too_large");return b;}};
   });
  },
  // One bounded byte range (each call still holds at most 64 MB). Used only by readers that stream a large
  // immutable document piece by piece; read() keeps its 256 MB whole-object guard unchanged.
  async readRange(key,start,end){
   if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<start||end-start+1>64_000_000)throw Error("r2_invalid_range");
   return getWithBodyRetry(key,{range:"bytes="+start+"-"+end},async r=>{
    if(r.status===404)return {done:null};
    if(r.status!==206)throw Error("r2_read_denied");
    const total=Number(String(r.headers.get("content-range")??"").split("/")[1]);
    return {body:b=>{
     if(!Number.isInteger(total)||b.length!==Math.min(end,total-1)-start+1)throw Error("r2_range_mismatch");
     return {bytes:b,total};
    }};
   },end-start+1);
  }
 };
 // Off-thread ranges for settlement-archive.cjs. Only for the real client: a worker cannot run a caller's own client.
 if(client===nativeFetch&&clock===systemClock)
  archive.sharedRange=require("./settlement-range-reader.cjs").rangeReader({account,bucket,access,secret},archive.readRange);
 return archive;
}
module.exports={makeArchive};
