"use strict";
// Throwaway read-only probe (handoff ci-2026-12-16-paper-cal-read-failures): HEAD sizes of settlement assessment
// objects, and per-field byte share of grade rows in one small intraday doc. Counts and sizes only; writes nothing.
const {createHash,createHmac}=require("node:crypto");
const {archiveFrom}=require("../morning-board-identity-join.cjs");
const hash=x=>createHash("sha256").update(x).digest("hex"),hmac=(k,x)=>createHmac("sha256",k).update(x).digest();
const e=process.env,account=e.MORNING_R2_ACCOUNT_ID,bucket=e.MORNING_R2_BUCKET,access=e.MORNING_R2_ACCESS_KEY_ID,secret=e.MORNING_R2_SECRET_ACCESS_KEY;
const host=account+".r2.cloudflarestorage.com";
async function head(key){
 const path="/"+bucket+"/"+key,stamp=new Date().toISOString().replace(/[:-]|\.\d{3}/g,""),date=stamp.slice(0,8),scope=date+"/auto/s3/aws4_request",content=hash("");
 const h={host,"x-amz-content-sha256":content,"x-amz-date":stamp},names=Object.keys(h).sort(),signed=names.join(";");
 const canonical=["GET",path,"",names.map(n=>n+":"+h[n]+"\n").join(""),signed,content].join("\n");
 const k4=hmac(hmac(hmac(hmac("AWS4"+secret,date),"auto"),"s3"),"aws4_request");
 h.authorization="AWS4-HMAC-SHA256 Credential="+access+"/"+scope+", SignedHeaders="+signed+", Signature="+hmac(k4,["AWS4-HMAC-SHA256",stamp,scope,hash(canonical)].join("\n")).toString("hex");
 const r=await fetch("https://"+host+path,{method:"GET",headers:{...h,range:"bytes=0-0"}});await r.arrayBuffer();const cr=r.headers.get("content-range");return r.status===206&&cr?Number(cr.split("/")[1]):r.status===404?null:"status_"+r.status;
}
const B="morning/paper-cal-v1/assessments/";
(async()=>{
 const out={};
 for(let t=Date.parse("2026-12-02");t<=Date.parse("2026-12-16");t+=86400000){
  const d=new Date(t).toISOString().slice(0,10);
  const keys=[d+".json",d+"-recovery.json",...(d>="2026-12-14"?Array.from({length:48},(_,h)=>d+"-intraday-"+String(Math.floor(h/2)).padStart(2,"0")+(h%2?"30":"00")+".json"):[])];
  for(const k of keys){const s=await head(B+k);if(s!==null)out[k]=typeof s==="number"?Math.round(s/1e5)/10+"MB":s;}
 }
 console.log(JSON.stringify({sizes:out}));
 // Field byte share in a small intraday doc.
 const a=archiveFrom(e);const small=Object.entries(out).filter(([k,v])=>k.includes("intraday")&&parseFloat(v)<200).sort((x,y)=>parseFloat(x[1])-parseFloat(y[1]))[0];
 if(small){const doc=JSON.parse((await a.read(B+small[0])).toString());const by={};let n=0;
  for(const r of doc.grades){n++;for(const [f,v] of Object.entries(r)){by[f]=(by[f]??0)+JSON.stringify(v).length+f.length+4;}}
  const tot=Object.values(by).reduce((x,y)=>x+y,0);
  console.log(JSON.stringify({doc:small[0],rows:n,bytesPerRow:Math.round(tot/n),topFields:Object.entries(by).sort((x,y)=>y[1]-x[1]).slice(0,15).map(([f,b])=>[f,Math.round(b/n)])}));}
})().catch(x=>{console.error("probe_failed",x?.message);process.exitCode=1;});
