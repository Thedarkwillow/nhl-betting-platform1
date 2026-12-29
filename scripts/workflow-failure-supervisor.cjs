"use strict";
// Classifies a finished critical workflow run, recovers it at most once when that is safe, and sends at most one
// deduplicated platform-channel alert per workflow and Pacific hour. Never rebackdates a capture or forecast.
const {dayClock}=require("./public-morning-readiness.cjs");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {safeDiscordWebhook}=require("../src/private-follow-discord-alerts.cjs");
const REPO="Thedarkwillow/nhl-betting-platform1";
const enc=x=>Buffer.from(JSON.stringify(x)+"\n"),dt=Date.parse,snow=x=>typeof x==="string"&&/^\d{16,22}$/.test(x);
// recover: a fresh dispatch is safe because the script is idempotent and guards its own clocks.
// Original captures are never re-dispatched here; the Cloudflare worker owns bounded capture retries.
const CRITICAL=Object.freeze({
 "Odds API DFS board recovery":{file:"odds-dfs-board-recovery.yml",platforms:["PrizePicks","Underdog"],recover:false},
 "Scheduled direct PrizePicks partner morning receipts":{file:"scheduled-direct-prizepicks-morning.yml",platforms:["PrizePicks"],recover:false},
 "Native Underdog morning roster research":{file:"native-underdog-morning-identity.yml",platforms:["Underdog"],recover:false},
 "Verified morning paper calibration":{file:"morning-paper-calibration.yml",platforms:["PrizePicks","Underdog"],recover:"calibration"},
 // Readiness runs context, capture and capture-check modes under one workflow. The run listing carries no inputs and
 // there is no verified per-mode receipt contract yet, so a later run never clears a failure (it may be another mode,
 // or a protected-window skip) and the supervisor never redispatches (the default inputs would run the wrong mode).
 // Alert-only until a same mode/date/slot receipt contract exists.
 "Independent traditional context readiness":{file:"independent-current-context-readiness.yml",platforms:["PrizePicks","Underdog"],recover:false,modal:true},
 "Multisport archived board model research":{file:"multisport-board-model-intake.yml",platforms:["PrizePicks","Underdog"],recover:true},
 "Paper grade performance summary":{file:"paper-grade-performance.yml",platforms:["PrizePicks","Underdog"],recover:true},
 "NFL upcoming slate context (shadow, restricted archive)":{file:"morning-nfl-upcoming-context.yml",platforms:["PrizePicks","Underdog"],recover:true}
});
const slug=n=>n.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
// Paper calibration runs several modes under one workflow, so a later success clears a failure only when it ran the
// same mode for the same Pacific assessment date (and, for a freeze, the same slot) and its receipt artifact proves
// the work completed. The mode comes from the run name; an unknown mode never clears a failure.
const CAL_STATUS={grade:"paper_grading_and_calibration_evaluated","grade-intraday":"paper_intraday_grading_evaluated",freeze:"pregame_freeze_evaluated"};
const calMode=r=>{const m=/\((grade|grade-intraday|freeze|diagnose)\)$/.exec(r?.display_title??"");return m?m[1]:null;};
const pacific=t=>{const p=dayClock(dt(t));return {date:p.date,hour:p.hour};};
function calibrationMatch(run,x){
 const mode=calMode(run);
 if(!mode||calMode(x)!==mode)return false;
 const a=pacific(run.run_started_at??run.created_at),b=pacific(x.run_started_at??x.created_at);
 return a.date===b.date&&(mode!=="freeze"||a.hour===b.hour);
}
function receiptVerifies(run,receipt){
 const mode=calMode(run),p=pacific(run.run_started_at??run.created_at);
 if(!receipt||receipt.kind!=="public_morning_paper_calibration_receipt_v1"||!CAL_STATUS[mode]||receipt.status!==CAL_STATUS[mode]||receipt.date!==p.date)return false;
 return mode!=="freeze"||receipt.slot===p.hour;
}
function classify(run,later,now){
 if(!run||run.head_branch!=="main"||!["schedule","workflow_dispatch","workflow_run","push"].includes(run.event))return "out_of_scope";
 const spec=CRITICAL[run.name];if(!spec)return "not_critical";
 if(run.conclusion==="cancelled")return "cancelled_not_a_failure";
 if(run.conclusion==="skipped")return "skipped_not_a_failure";
 if(!["failure","timed_out"].includes(run.conclusion))return "not_failed";
 const cal=spec.recover==="calibration";
 if(spec.modal)return dt(now)-dt(run.created_at)>6*3600000?"stale_failure_not_acted_on":"genuine_failure";
 const after=later.filter(x=>x.id!==run.id&&dt(x.created_at)>dt(run.created_at)&&(!cal||calibrationMatch(run,x)));
 if(after.some(x=>x.conclusion==="success"&&(!cal||receiptVerifies(run,x.receipt))))return "recovered_by_later_run";
 if(after.some(x=>["queued","in_progress","waiting","pending","requested"].includes(x.status)))return "retry_pending";
 if(dt(now)-dt(run.created_at)>6*3600000)return "stale_failure_not_acted_on";
 return "genuine_failure";
}
async function gh(client,token,path,init={}){
 const r=await client("https://api.github.com"+path,{...init,headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"workflow-failure-supervisor/1.0",...(init.headers??{})}});
 return r;
}
async function laterRuns(client,token,run){
 const r=await gh(client,token,"/repos/"+REPO+"/actions/workflows/"+CRITICAL[run.name].file+"/runs?per_page=30&branch=main");
 if(!r.ok)throw Error("run_listing_unavailable");
 const d=await r.json();if(!Array.isArray(d.workflow_runs))throw Error("run_listing_invalid");
 return d.workflow_runs;
}
// Minimal reader for the single JSON file in a GitHub artifact zip (stored or deflated), via the central directory.
function unzipOnly(buf){
 const zlib=require("node:zlib");let e=-1;
 for(let i=buf.length-22;i>=Math.max(0,buf.length-65557);i--)if(buf.readUInt32LE(i)===0x06054b50){e=i;break;}
 if(e<0||buf.readUInt16LE(e+10)!==1)throw Error("artifact_zip_invalid");
 const c=buf.readUInt32LE(e+16);if(buf.readUInt32LE(c)!==0x02014b50)throw Error("artifact_zip_invalid");
 const method=buf.readUInt16LE(c+10),size=buf.readUInt32LE(c+20),off=buf.readUInt32LE(c+42);
 if(buf.readUInt32LE(off)!==0x04034b50||size>1_000_000)throw Error("artifact_zip_invalid");
 const data=buf.subarray(off+30+buf.readUInt16LE(off+26)+buf.readUInt16LE(off+28)).subarray(0,size);
 return method===0?data:method===8?zlib.inflateRawSync(data,{maxOutputLength:5_000_000}):(()=>{throw Error("artifact_zip_invalid");})();
}
// Receipt artifact of a later calibration run; null when absent, expired or unreadable (never treated as success).
async function calibrationReceipt(client,token,id){
 try{
  const r=await gh(client,token,"/repos/"+REPO+"/actions/runs/"+id+"/artifacts?per_page=20");if(!r.ok)return null;
  const art=(await r.json()).artifacts?.find(x=>x.name==="morning-paper-calibration-receipt"&&!x.expired);if(!art)return null;
  const z=await gh(client,token,"/repos/"+REPO+"/actions/artifacts/"+art.id+"/zip");if(!z.ok)return null;
  return JSON.parse(unzipOnly(Buffer.from(await z.arrayBuffer())).toString("utf8"));
 }catch{return null;}
}
async function notify(a,env,{key,platform,text},client=fetch){
 if(env.PROJECT_DISCORD_ALERTS_ENABLED!=="1"||env.PROJECT_DISCORD_PLATFORM_ROUTING_ENABLED!=="1")return "disabled";
 let routes;try{routes=JSON.parse(env.PROJECT_DISCORD_PLATFORM_ROUTES??"{}");}catch{return "route_unverified";}
 const d=routes[platform.toLowerCase()+"-props"],guild=env.PROJECT_DISCORD_GUILD_ID;
 if(!d||!safeDiscordWebhook(d.webhookUrl)||!snow(d.channelId)||!snow(guild)||new URL(d.webhookUrl).port)return "route_unverified";
 const opts={redirect:"error",signal:AbortSignal.timeout(12000)};
 try{
  const m=await client(d.webhookUrl,opts);if(!m.ok)return "route_unverified";const v=await m.json();
  if(v.guild_id!==guild||v.channel_id!==d.channelId)return "route_unverified";
  const root="morning/ops/failure-alerts-v1/"+key+"/"+platform.toLowerCase();
  const claim=enc({kind:"workflow_failure_alert_claim_v1",key,platform});
  if(!await a.putIfAbsent(root+"-claim.json",claim))return "already_claimed";
  const post=await client(d.webhookUrl+"?wait=true",{...opts,method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({content:text.slice(0,1900),allowed_mentions:{parse:[]}})});
  if(!post.ok)return "delivery_unconfirmed";const receipt=await post.json();if(!snow(receipt.id)||receipt.channel_id!==d.channelId)return "delivery_unconfirmed";
  await immutable(a,root+"-receipt.json",enc({kind:"workflow_failure_alert_receipt_v1",key,platform,deliveryDigest:sha(enc(receipt.id))}));return "confirmed";
 }catch{return "delivery_unconfirmed";}
}
async function supervise(env,{client=fetch,make=archiveFrom,clock=()=>new Date().toISOString(),send=notify}={}){
 const run=JSON.parse(env.SUPERVISED_RUN??"null"),now=clock(),out={kind:"workflow_failure_supervision_v1",at:now,workflow:run?.name??null,runId:run?.id??null,paidRequests:0};
 const spec=run&&CRITICAL[run.name];
 if(!spec)return {...out,status:classify(run,[],now)};
 let later=await laterRuns(client,env.GITHUB_TOKEN,run);
 if(spec.recover==="calibration"){
  // Fetch receipts only for later successful runs of the same mode and date (at most three).
  const cands=later.filter(x=>x.id!==run.id&&dt(x.created_at)>dt(run.created_at)&&x.conclusion==="success"&&calibrationMatch(run,x)).slice(0,3);
  const receipts=new Map();for(const x of cands)receipts.set(x.id,await calibrationReceipt(client,env.GITHUB_TOKEN,x.id));
  later=later.map(x=>receipts.has(x.id)?{...x,receipt:receipts.get(x.id)}:x);
 }
 const status=classify(run,later,now);
 if(status!=="genuine_failure")return {...out,status};
 const a=make(env),p=dayClock(dt(now)),key=p.date+"/"+p.hour+"/"+slug(run.name);
 out.recovery="not_applicable";
 if(spec.recover&&run.run_attempt===1){
  const claim=enc({run:run.id}),root="morning/ops/failure-recovery-v1/"+key;
  if(!await a.putIfAbsent(root+"-claim.json",claim))out.recovery="already_attempted";
  else{
   const inputs=spec.recover==="calibration"?{mode:["06","09"].includes(p.hour)?"freeze":"grade"}:undefined;
   const r=await gh(client,env.GITHUB_TOKEN,"/repos/"+REPO+"/actions/workflows/"+spec.file+"/dispatches",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ref:"main",...(inputs?{inputs}:{})})});
   out.recovery=[200,204].includes(r.status)?"redispatched_once":"redispatch_rejected";
  }
 }
 const text="**"+run.name+" failed ("+run.conclusion+")**\nPacific "+p.date+" "+p.hour+":00 hour. Recovery: "+out.recovery.replaceAll("_"," ")+". Archived evidence is unchanged; no backdating.\nhttps://github.com/"+REPO+"/actions/runs/"+run.id;
 out.alerts={};
 for(const platform of spec.platforms)out.alerts[platform]=await send(a,env,{key,platform,text});
 return {...out,status};
}
// Missing-freeze audit: a freeze can only exist if made inside its own capture hour, so this only reports.
async function auditFreezes(env,{make=archiveFrom,clock=()=>new Date().toISOString(),send=notify}={}){
 const now=clock(),p=dayClock(dt(now)),date=env.AUDIT_DATE||p.date,slot=env.AUDIT_SLOT;
 if(!["06","09"].includes(slot)||!/^\d{4}-\d\d-\d\d$/.test(date))throw Error("invalid_audit_scope");
 const a=make(env),lanes=[["NHL","scheduled"],["NFL","scheduled"],["NHL","underdog-scheduled"],["NFL","underdog-scheduled"],["NBA","underdog-scheduled"]];
 const rows=[];
 for(const [sport,lane] of lanes){
  const raw=await a.read(["morning/paper-cal-v1",date,slot,sport,lane,"receipt.json"].join("/"),{missingOk:true});
  rows.push({sport,lane,platform:lane.startsWith("underdog")?"Underdog":"PrizePicks",status:raw?"freeze_receipt_present":"freeze_receipt_missing"});
 }
 const out={kind:"morning_freeze_audit_v1",at:now,date,slot,scopes:rows,paidRequests:0,alerts:{}};
 for(const platform of ["PrizePicks","Underdog"]){
  const miss=rows.filter(r=>r.platform===platform&&r.status==="freeze_receipt_missing");
  if(!miss.length){out.alerts[platform]="not_needed";continue;}
  const text="**"+platform+" "+date+" "+slot+":00 Pacific prediction freeze missing**\n"+miss.map(r=>r.sport+" ("+r.lane+")").join(", ")+"\nA freeze cannot be made after its capture hour; nothing is backfilled or backdated.";
  out.alerts[platform]=await send(a,env,{key:date+"/"+slot+"/freeze-audit",platform,text});
 }
 return out;
}
if(require.main===module)(async()=>{
 if(process.argv[2]==="receipt-smoke"){
  // Read-only check that a real receipt artifact of a recent successful calibration run parses (no archive access).
  const r=await gh(fetch,process.env.GITHUB_TOKEN,"/repos/"+REPO+"/actions/workflows/morning-paper-calibration.yml/runs?per_page=20&branch=main&status=success");
  const runs=r.ok?(await r.json()).workflow_runs??[]:[];let parsed=null;
  for(const x of runs.filter(x=>x.event!=="push").slice(0,5)){parsed=await calibrationReceipt(fetch,process.env.GITHUB_TOKEN,x.id);if(parsed)break;}
  console.log(JSON.stringify({receiptSmoke:parsed?.kind==="public_morning_paper_calibration_receipt_v1"?"parsed":"unavailable",status:parsed?.status??null}));
  if(parsed?.kind!=="public_morning_paper_calibration_receipt_v1")process.exitCode=1;return;
 }
 const r=process.argv[2]==="audit"?await auditFreezes(process.env):await supervise(process.env);
 console.log(JSON.stringify(r));
})().catch(e=>{const at=String(e?.stack??"").split("\n").map(l=>/\/(src|scripts)\/([a-z0-9-]+\.cjs):(\d+)/.exec(l)).filter(Boolean).slice(0,3).map(f=>f[1]+"/"+f[2]+":"+f[3]);
 console.error("Workflow supervision stopped safely.");console.error(JSON.stringify({reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified",errorClass:e?.name??null,at}));process.exitCode=1;});
module.exports={CRITICAL,classify,supervise,auditFreezes,notify,unzipOnly,calMode};
