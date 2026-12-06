"use strict";
// Secondary copy of already verified R2 pages. Never access a public or legacy repo.
const {scan,plan,pageKey,partition,seasons}=require("./bdl-history-archive.cjs");
const multi=require("../src/bdl-multisport-history.cjs"),aux=require("../src/bdl-auxiliary-history.cjs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const REPO="Thedarkwillow/bdl-historical-archive";
async function backupPlan(a){
 const parts=[...seasons.map(y=>partition("games",y)),...(await plan(a)).filter(p=>p.kind!=="games")];
 for(const sport of ["NHL","NFL",...multi.esports])await multi.planSport(sport,async(p,o)=>{parts.push(p);return scan(a,p,o);});
 parts.push(...(await aux.plan(a,scan)).all);return [...new Map(parts.map(p=>[p.id,p])).values()];
}
async function mirror(archive,parts,{token,client=fetch,cap=12,retryDelayMs=1500}={}){
 if(!token)return {status:"private_backup_credentials_missing",mirrored:0,verified:0,providerRequests:0};
 if(!Number.isInteger(cap)||cap<1||cap>40)throw Error("mirror_cap");
 const base="https://api.github.com/repos/"+REPO;
 const req=(url,method="GET",body)=>client(url,{method,headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"},body:body?JSON.stringify(body):undefined,redirect:"error",signal:AbortSignal.timeout(20000)});
 let mirrored=0,verified=0;
 const check=async()=>{const response=await req(base);if(!response.ok)throw Error("backup_repo_unavailable");const d=await response.json();if(d.private!==true||d.full_name!==REPO||d.visibility!=="private"||d.default_branch!=="main")throw Error("backup_repo_not_private");};
 await check();
 for(const p of parts){
  if(mirrored>=cap)break;
  await scan(archive,p,{visit:async(_d,e,bytes)=>{
   if(mirrored>=cap)return;
   if(bytes.length>700000)throw Error("backup_page_too_large");
   const path=pageKey(p,e.index).replace(/^morning\//,""),url=base+"/contents/"+path;
   let response=await req(url+"?ref=main");
   if(response.status===404){await check();const put=await req(url,"PUT",{message:"Archive verified BDL page",content:bytes.toString("base64"),branch:"main"});if(!put.ok)throw Error("backup_write_failed");mirrored++;response=await req(url+"?ref=main");}
   for(let attempt=0;!response.ok&&attempt<4&&[404,403,429,500,502,503,504].includes(response.status);attempt++){const ra=Number(response.headers?.get?.("retry-after")),wait=Number.isFinite(ra)&&ra>0?Math.min(ra*1000,60000):retryDelayMs*(attempt+1)*(response.status===403||response.status===429?8:1);await new Promise(r=>setTimeout(r,wait));response=await req(url+"?ref=main");}
   if(!response.ok)throw Error("backup_read_failed_"+response.status);const d=await response.json();
   if(d.encoding!=="base64"||!Buffer.from(d.content,"base64").equals(bytes))throw Error("backup_digest_mismatch");verified++;
  }});
 }
 return {status:verified>0?"private_backup_verified":"private_backup_no_verified_pages",mirrored,verified,providerRequests:0,rawRowsPublished:0,cap,capReached:mirrored>=cap};
}
if(require.main===module)(async()=>{const token=process.env.BDL_PRIVATE_ARCHIVE_TOKEN;if(!token){console.log(JSON.stringify({status:"private_backup_credentials_missing",mirrored:0,providerRequests:0}));process.exitCode=1;return;}const a=archiveFrom(process.env),parts=await backupPlan(a);const cap=Number(process.env.BDL_BACKUP_CAP||12);const r=await mirror(a,parts,{token,cap});console.log(JSON.stringify(r));if(r.status!=="private_backup_verified")process.exitCode=1;})().catch(e=>{const m=/^backup_[a-z_0-9]+$|^mirror_cap$|^immutable_readback_mismatch$/.test(e?.message??"")?e.message:"unclassified";console.log(JSON.stringify({status:"private_backup_stopped_safely",reason:m,providerRequests:0}));console.error("Private backup stopped safely");process.exitCode=1;});
module.exports={mirror,REPO,backupPlan};
