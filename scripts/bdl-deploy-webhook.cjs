"use strict";
// Run only from trusted main workflow with existing restricted credentials. No stdout from deployment tools or provider payloads.
const {spawnSync}=require("node:child_process"),{writeFileSync,unlinkSync}=require("node:fs"),{resolve}=require("node:path"),{setTimeout:pause}=require("node:timers/promises"),{createHash}=require("node:crypto");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const {accountEvidence,protectedWindow}=require("./bdl-history-archive.cjs");
const BASE="morning/bdl-webhooks/v1/",NAME="bdl-research-webhook-receiver",STOP=Date.parse("2026-12-07T08:00:00Z");
const events=["nba.game.started","nba.game.ended","nhl.game.started","nhl.game.ended","nfl.game.started","nfl.game.ended"];
const uuid=x=>typeof x==="string"&&/^[a-f0-9-]{36}$/i.test(x),sha=b=>createHash("sha256").update(b).digest("hex");
// Bounded, read-only health probes tolerate deployment propagation; never bypass access controls.
async function verifyHealth(origin,{accepting=false,client=fetch,wait=pause}={}){
 let reason="worker_health_unverified";
 for(let i=0;i<5;i++){
  if(i)await wait(4000);
  let res;
  try{res=await client(origin+"/health",{redirect:"manual",signal:AbortSignal.timeout(8000)});}catch{reason="worker_health_network";continue;}
  if([401,403].includes(res.status))throw Error("worker_health_http_"+res.status);
  if(res.status>=300&&res.status<400)throw Error("worker_health_redirect");
  if(!res.ok){reason="worker_health_http_"+res.status;continue;}
  let data;try{data=await res.json();}catch{reason="worker_health_non_json";continue;}
  if(data?.service!=="bdl-receiver-v1"){reason="worker_health_service_mismatch";continue;}
  if(accepting&&data.accepting!==true){reason="worker_health_not_accepting";continue;}
  return true;
 }
 throw Error(reason);
}
async function main(env=process.env,{clock=Date.now}={}){
 if(clock()+120000>=STOP)return {status:"trial_deadline",calls:0,receiverDeployed:false,signedProviderTestVerified:false};
 if(protectedWindow(clock())||protectedWindow(clock()+20000))return {status:"protected_morning_window",calls:0,receiverDeployed:false,signedProviderTestVerified:false};
 if(!env.CLOUDFLARE_API_TOKEN||!env.CLOUDFLARE_ACCOUNT_ID||!env.BALLDONTLIE||!env.MORNING_R2_BUCKET)return {status:"deployment_credentials_missing"};
 const a=archiveFrom(env),read=async k=>{const b=await a.read(BASE+k,{missingOk:true});return b?JSON.parse(b):null;},save=(k,v)=>immutable(a,BASE+k,Buffer.from(JSON.stringify(v)+"\n"));
 const prior=await read("registration-verified.json");if(prior)return {status:"provider_test_already_verified",...prior};
 if(await read("registration-claim.json"))return {status:"registration_uncertain_manual_reconciliation_required"};
 let calls=0,trial;
 const request=async(path,{method="GET",body,bearer=false}={})=>{
  if(calls)await pause(16000);
  if(Date.now()+20000>=Math.min(STOP,trial?Date.parse(trial.stopAt):STOP)||protectedWindow(Date.now()))throw Error("trial_deadline");
  calls++;const res=await fetch("https://api.balldontlie.io"+path,{method,headers:{Authorization:bearer?"Bearer "+env.BALLDONTLIE:env.BALLDONTLIE,Accept:"application/json","Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{}),redirect:"error",signal:AbortSignal.timeout(20000)});
  if(!res.ok)throw Error("provider_http_"+res.status);return res.json();
 };
 await save("destination-probe.json",{synthetic:true,kind:"bdl_webhook_probe_v1"});
 trial=accountEvidence(await request("/account/v1/subscriptions",{bearer:true}),Date.now,{ownerTrialWindow:true}).trial;
 if(!trial||trial.product!=="all_access_v3")return {status:"trial_unverified",calls};
 if(!/^[a-z0-9][a-z0-9-]{1,62}$/.test(env.MORNING_R2_BUCKET))throw Error("bucket_scope");
 const cfg=resolve("scheduler/bdl-webhook-receiver/wrangler.generated.json");
 const deployEnv=Object.fromEntries(["PATH","HOME","USER","TMPDIR","CI","CLOUDFLARE_API_TOKEN","CLOUDFLARE_ACCOUNT_ID"].filter(k=>env[k]).map(k=>[k,env[k]]));
 const wrangler=(args,input)=>{const p=spawnSync("npx",["--yes","wrangler@4",...args,"--config",cfg],{input,encoding:"utf8",timeout:180000,maxBuffer:1000000,env:deployEnv});if(p.status!==0)throw Error("worker_deploy_or_secret_failed");return p.stdout;};
 writeFileSync(cfg,JSON.stringify({name:NAME,main:"worker.mjs",compatibility_date:"2026-11-01",compatibility_flags:["nodejs_compat"],workers_dev:true,preview_urls:false,vars:{BDL_STOP_AT:trial.stopAt},r2_buckets:[{binding:"ARCHIVE",bucket_name:env.MORNING_R2_BUCKET}]}),{flag:"wx"});
 try{
  const out=wrangler(["deploy"]);const urls=[...new Set(out.match(/https:\/\/bdl-research-webhook-receiver\.[a-z0-9-]+\.workers\.dev/g)??[])];if(urls.length!==1)throw Error("worker_url_unverified");
  const url=urls[0]+"/webhooks/bdl";await verifyHealth(urls[0]);
  const list=await request("/webhooks/v1/endpoints");if(!Array.isArray(list.data))throw Error("endpoint_list_schema");if(list.data.some(x=>x.url===url))return {status:"existing_endpoint_requires_secret_reconciliation",calls};
  const claim=Buffer.from(JSON.stringify({url,events,observedAt:new Date().toISOString()})+"\n");if(!await a.putIfAbsent(BASE+"registration-claim.json",claim))throw Error("registration_uncertain");if(!(await a.read(BASE+"registration-claim.json")).equals(claim))throw Error("registration_uncertain");
  const d=(await request("/webhooks/v1/endpoints",{method:"POST",body:{url,event_types:events,description:"Trial-only research lifecycle receiver"}})).data;
  if(!uuid(d?.id)||d.url!==url||typeof d.secret!=="string"||!d.secret.startsWith("whsec_"))throw Error("endpoint_schema");
  // Signing secret is passed only on stdin; never archived or printed.
  wrangler(["secret","put","BDL_SIGNING_SECRET"],d.secret+"\n");
  await save("registered-endpoint.json",{id:d.id,url,eventTypes:events,stopAt:trial.stopAt});
  await verifyHealth(urls[0],{accepting:true});
  const test=await request("/webhooks/v1/endpoints/"+d.id+"/test",{method:"POST"});
  if(test.success!==true||test.status!==200)throw Error("provider_test_failed");
  const receipt=await read("provider-test-receipt.json");if(receipt?.kind!=="bdl_signed_test_v1"||!/^[a-f0-9]{64}$/.test(receipt.receiptDigest)||Date.parse(receipt.observedAt)<Date.parse(JSON.parse(claim).observedAt))throw Error("provider_receipt_missing");
  const raw=await a.read(BASE+receipt.receiptDigest+".json");if(!Buffer.isBuffer(raw)||sha(raw)!==receipt.receiptDigest)throw Error("provider_receipt_digest");
  const result={receiverDeployed:true,endpointRegistered:true,signedProviderTestVerified:true,receiptDigest:receipt.receiptDigest,liveGameDeliveryVerified:false,gradingTriggered:false,stopAt:trial.stopAt};
  await save("registration-verified.json",result);return {status:"provider_test_verified",...result,calls};
 }finally{unlinkSync(cfg);}
}
if(require.main===module)main().then(v=>{console.log(JSON.stringify(v));if(!["provider_test_verified","provider_test_already_verified","protected_morning_window","trial_deadline"].includes(v.status))process.exitCode=1;}).catch(e=>{console.log(JSON.stringify({status:/^(provider_http_\d+|worker_[a-z_0-9]+|trial_deadline|bucket_scope|endpoint_schema|endpoint_list_schema|registration_uncertain|provider_test_failed|provider_receipt_missing|provider_receipt_digest)$/.test(e.message)?e.message:"webhook_setup_stopped"}));process.exitCode=1;});
module.exports={main,verifyHealth};
