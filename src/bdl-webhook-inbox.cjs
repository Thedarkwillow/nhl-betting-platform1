"use strict";
// Signature and immutable inbox primitives. Not a deployed receiver or grading signal.
const {createHmac,createHash,timingSafeEqual}=require("node:crypto");
const sha=b=>createHash("sha256").update(b).digest("hex");
async function receive({raw,headers,secret,archive,clock=Date.now}){
 if(!Buffer.isBuffer(raw)||raw.length>1000000||typeof secret!=="string"||secret.length<16)return {status:400};
 const stamp=headers.get("x-bdl-webhook-timestamp")??"",sig=headers.get("x-bdl-webhook-signature")??"",id=headers.get("x-bdl-webhook-id")??"";
 if(!/^\d{10}$/.test(stamp)||!/^v1=[a-f0-9]{64}$/.test(sig)||!/^evt_[a-zA-Z0-9_-]{1,128}$/.test(id)||Math.abs(clock()-Number(stamp)*1000)>300000)return {status:401};
 const expected=createHmac("sha256",secret).update(stamp+".").update(raw).digest(),got=Buffer.from(sig.slice(3),"hex");if(!timingSafeEqual(expected,got))return {status:401};
 let body;try{body=JSON.parse(raw);}catch{return {status:400};}
 if(!body||typeof body!=="object"||Array.isArray(body))return {status:400};
 // Signed body content, not the unsigned event header, is the immutable dedup key.
 const digest=sha(raw),key="morning/bdl-webhooks/v1/"+digest+".json";
 try{const created=await archive.putIfAbsent(key,raw);const readback=await archive.read(key);if(!Buffer.isBuffer(readback)||!raw.equals(readback))return {status:503};return {status:200,receiptDigest:digest,duplicate:!created,gradingTriggered:false};}catch{return {status:503};}
}
module.exports={receive};
