"use strict";
// Stores KashRock restricted observations in the existing restricted Cloudflare R2 archive (immutable, readback verified).
// Replaces the legacy private repository branch. Counts-only output; never prints rows or credentials.
const fs=require("node:fs");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const PREFIX="morning/esports-kashrock-v1/";
const KIND="restricted_kashrock_source_observations_v1";
function keyFor(now,{runId="0",attempt="1"}={}){
 const {date,hour}=dayClock(Date.parse(now)),slot=["06","09"].includes(String(hour).padStart(2,"0"))?String(hour).padStart(2,"0"):"manual-"+runId+"-"+attempt;
 return {date,slot,key:PREFIX+date+"/"+slot+".json"};
}
async function archive(a,bytes,{now=new Date().toISOString(),runId,attempt}={}){
 const doc=JSON.parse(bytes.toString());
 if(doc.kind!==KIND||doc.originalOffersVerified!==false||!Array.isArray(doc.rows)||doc.rows.length>20000)throw Error("invalid_kashrock_observations");
 const first=keyFor(now,{runId,attempt});
 let key=first.key;
 // The first capture of a slot is never replaced; a later capture in the same slot is retained under a retry key.
 if(await a.read(key,{missingOk:true})&&!Buffer.from(await a.read(key)).equals(bytes))key=PREFIX+first.date+"/"+first.slot+"-retry-"+sha(bytes).slice(0,16)+".json";
 const digest=await immutable(a,key,bytes);
 return {status:"kashrock_r2_archive_verified",date:first.date,slot:first.slot,rows:doc.rows.length,digest,providerRequests:0,rawRowsPublished:0};
}
async function readRecent(a,{now=new Date().toISOString(),days=60}={}){
 const files=[];let missing=0,invalid=0;
 for(let i=0;i<days;i++){
  const date=dayClock(Date.parse(now)-i*86400000).date;
  for(const slot of ["06","09"]){
   const raw=await a.read(PREFIX+date+"/"+slot+".json",{missingOk:true});
   if(!raw){missing++;continue;}
   try{const f=JSON.parse(raw.toString());if(f.kind!==KIND)throw Error();files.push(f);}catch{invalid++;}
  }
 }
 return {files,missing,invalid};
}
if(require.main===module)(async()=>{
 const file=process.argv[2];
 if(!file||!fs.existsSync(file)){console.log(JSON.stringify({status:"no_accepted_source_observations"}));return;}
 const r=await archive(archiveFrom(process.env),fs.readFileSync(file),{runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT});
 console.log(JSON.stringify(r));
})().catch(()=>{console.error("KashRock R2 archive stopped safely");process.exitCode=1;});
module.exports={keyFor,archive,readRecent,PREFIX};
