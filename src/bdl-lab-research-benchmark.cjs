"use strict";
// Fixed, research-only benchmark; no prediction generation, subscription changes or bets.
const {createHash}=require("node:crypto");
const BASE="morning/bdl-history/v1/lab-benchmark/nba-points-v1";
const {scope}=require("./bdl-auxiliary-history.cjs");
const pos=x=>Number.isSafeInteger(x)&&x>0;
const uuid=x=>typeof x==="string"&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x);
const seasons=["2024-25","2025-26","2026-27"];
const slugs=["pp_season_avg_vs_line","pp_last_n_avg","pp_vs_opponent","pp_minutes_trend"];
const name="Research NBA points fixed benchmark v1 (Dec 2026)";
function modelSpec(catalog){
 const factors=slugs.map(slug=>{const matches=catalog.filter(x=>x.sport==="nba"&&x.slug===slug&&pos(x.id));if(matches.length!==1)throw Error("lab_factor_missing");return {factor_id:matches[0].id,importance:"medium"};});
 return {name,description:"Fixed research-only benchmark. No production promotion.",sport:"nba",bet_type:"over_under",model_type:"player_prop",prop_type:"points",mode:"simple",factors};
}
const digest=b=>createHash("sha256").update(b).digest("hex");
async function run({archive,scan,request,immutable,remaining,clock=Date.now}){
 const read=async k=>{const b=await archive.read(BASE+"/"+k,{missingOk:true});return b?JSON.parse(b):null;};
 const save=async(k,value)=>immutable(archive,BASE+"/"+k,Buffer.from(JSON.stringify(value)+"\n"));
 const post=async(k,path,body,validate)=>{
  const prior=await read(k+".result.json");if(prior)return prior;
  if(await read(k+".claim.json"))throw Error("lab_mutation_uncertain");
  if(remaining()<1)throw Error("lab_budget");
  const claim=Buffer.from(JSON.stringify({requestDigest:digest(JSON.stringify(body)),claimedAt:new Date(clock()).toISOString()})+"\n");
  if(!await archive.putIfAbsent(BASE+"/"+k+".claim.json",claim))throw Error("lab_mutation_uncertain");
  const check=await archive.read(BASE+"/"+k+".claim.json");if(!Buffer.isBuffer(check)||!check.equals(claim))throw Error("lab_mutation_uncertain");
  const raw=await request(new URL("https://api.balldontlie.io"+path),false,true,{method:"POST",body});const doc=JSON.parse(raw);
  validate(doc.data);const receipt={observedAt:new Date(clock()).toISOString(),request:body,rawSha256:digest(raw),response:raw.toString("base64")};
  await save(k+".result.json",receipt);return receipt;
 };
 const payload=r=>{const raw=Buffer.from(r.response,"base64");if(digest(raw)!==r.rawSha256)throw Error("lab_digest");return JSON.parse(raw).data;};
 const report={status:"lab_not_started",modelCreated:false,evaluations:[],modelApproved:false,researchOnly:true};
 try{
  const catalog=[];const p=scope("lab_factors","NBA");const found=await scan(archive,p,{visit:d=>catalog.push(...d.data)});
  if(!found.complete)return {...report,status:"lab_catalog_pending"};
  const spec=modelSpec(catalog);
  const model=payload(await post("create","/lab/v1/models",spec,x=>{if(!pos(x?.id)||x.name!==name||x.sport!=="nba"||x.model_type!=="player_prop"||x.prop_type!=="points")throw Error("lab_model_scope");}));
  if(!pos(model?.id)||model.name!==name||model.sport!=="nba"||model.model_type!=="player_prop"||model.prop_type!=="points")throw Error("lab_model_scope");
  report.modelCreated=true;
  for(const season of seasons){
   const final=await read("evaluation-"+season+".final.json");
   if(final){const d=payload(final);report.evaluations.push({season,status:d.status,outputPresent:d.output!=null});if(d.status!=="completed")return {...report,status:"lab_evaluation_failed"};continue;}
   if(remaining()<1)return {...report,status:"lab_budget_checkpoint"};
   const job=payload(await post("evaluation-"+season,"/lab/v1/models/"+model.id+"/performance",{season},x=>{if(!uuid(x?.id)||x.model_id!==model.id||x.job_type!=="evaluate")throw Error("lab_job_scope");}));
   if(!uuid(job.id)||job.model_id!==model.id||job.job_type!=="evaluate")throw Error("lab_job_scope");
   if(remaining()<1){report.evaluations.push({season,status:"submitted"});return {...report,status:"lab_evaluation_submitted"};}
   let n=0;while(await read("evaluation-"+season+".poll-"+n+".json"))n++;
   if(n>=12)return {...report,status:"lab_poll_limit"};
   const raw=await request(new URL("https://api.balldontlie.io/lab/v1/jobs/"+job.id),false,true),doc=JSON.parse(raw),d=doc.data;
   if(d?.id!==job.id||d.model_id!==model.id||d.job_type!=="evaluate"||!["pending","running","completed","failed","cancelled"].includes(d.status))throw Error("lab_job_scope");
   const receipt={observedAt:new Date(clock()).toISOString(),rawSha256:digest(raw),response:raw.toString("base64")};
   await save("evaluation-"+season+".poll-"+n+".json",receipt);
   report.evaluations.push({season,status:d.status,outputPresent:d.output!=null});
   if(["completed","failed","cancelled"].includes(d.status)){await save("evaluation-"+season+".final.json",receipt);}
   // One poll per run. Never overwrite prior season results.
   return {...report,status:d.status==="completed"?"lab_season_completed":d.status==="failed"||d.status==="cancelled"?"lab_evaluation_failed":"lab_evaluation_running"};
  }
  return {...report,status:"lab_all_available_seasons_completed"};
 }catch(e){if(["source_http_401","source_http_429","trial_deadline","protected_morning_window"].includes(e.message))throw e;return {...report,status:/^(lab_[a-z_]+|source_http_\d+)$/.test(e.message)?e.message:"lab_stopped"};}
}
module.exports={modelSpec,run,seasons};
