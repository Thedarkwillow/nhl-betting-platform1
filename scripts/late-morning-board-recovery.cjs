"use strict";
// Late collection is research-only, not an original slot or a forecast freeze.
const {dayClock}=require("./public-morning-readiness.cjs");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {readScheduled}=require("./independent-nhl-ranking-intake.cjs");
const {nativeScheduled}=require("./multisport-board-model-intake.cjs");
const {snapshot}=require("./odds-dfs-morning-movement.cjs");
const {run:manual}=require("./manual-multisport-archive-capture.cjs");
const {safeDiscordWebhook}=require("../src/private-follow-discord-alerts.cjs");
const enc=x=>Buffer.from(JSON.stringify(x)+"\n"),dt=Date.parse,snow=x=>typeof x==="string"&&/^\d{16,22}$/.test(x);
const sports=["NBA","NHL","NFL","CS2","VALORANT","DOTA2","LOL","COD"];
function authorized(env,at){
 const p=dayClock(dt(at)),slot=env.RECOVERY_SLOT;
 return env.GITHUB_EVENT_NAME==="workflow_dispatch"&&env.GITHUB_REF==="refs/heads/main"&&env.GITHUB_RUN_ATTEMPT==="1"&&/^\d+$/.test(env.GITHUB_RUN_ID??"")&&env.RECOVERY_DATE===p.date&&((slot==="06"&&p.hour==="07")||(slot==="09"&&p.hour==="10"));
}
async function missing(a,date,slot,at,{partner=readScheduled,native=nativeScheduled,odds=snapshot}={}){
 const result=[];
 for(const [platform,sport] of [["PrizePicks","NHL"],["PrizePicks","NFL"],...sports.map(s=>["Underdog",s])]){
  try{const x=platform==="PrizePicks"?await partner(a,date,slot,at,sport):await native(a,date,slot,sport,at);
   result.push({platform,sport,status:x?"verified_original_slot":"missing_receipt"});}
  catch{result.push({platform,sport,status:"unverified_receipt_no_retry"});}
 }
 try{const x=await odds(a,date,slot);for(const platform of ["PrizePicks","Underdog"]){
  const key=platform.toLowerCase(),seen=!!x&&[...x.events.values()].some(e=>e.sport==="NBA"&&e.d.rows.some(r=>r.book===key));
  result.push({platform,sport:"NBA",source:"The Odds API",status:seen?"verified_source_sample":"primary_missing_no_automatic_extra_credits"});
 }}catch{for(const platform of ["PrizePicks","Underdog"])result.push({platform,sport:"NBA",source:"The Odds API",status:"primary_unverified_no_automatic_extra_credits"});}
 return result;
}
async function notify(a,env,{date,slot,platform,scopes,runId},client=fetch){
 if(env.PROJECT_DISCORD_ALERTS_ENABLED!=="1"||env.PROJECT_DISCORD_PLATFORM_ROUTING_ENABLED!=="1")return "disabled";
 if(!scopes.length)return "not_needed";
 let routes;try{routes=JSON.parse(env.PROJECT_DISCORD_PLATFORM_ROUTES??"{}");}catch{return "route_unverified";}
 const d=routes[platform.toLowerCase()+"-props"],guild=env.PROJECT_DISCORD_GUILD_ID;
 if(!d||!safeDiscordWebhook(d.webhookUrl)||!snow(d.channelId)||!snow(guild)||new URL(d.webhookUrl).port)return "route_unverified";
 const opts={redirect:"error",signal:AbortSignal.timeout(12000)};
 try{
  const m=await client(d.webhookUrl,opts);if(!m.ok)return "route_unverified";const v=await m.json();
  if(v.guild_id!==guild||v.channel_id!==d.channelId)return "route_unverified";
  const root="morning/late-recovery-v1/"+date+"/"+slot+"/discord-"+platform.toLowerCase();
  const claim=enc({kind:"capture_failure_alert_claim_v1",date,slot,platform,runId});
  if(!await a.putIfAbsent(root+"-claim.json",claim))return "already_claimed";
  if(!(await a.read(root+"-claim.json")).equals(claim))throw Error("claim");
  const content="**"+platform+" "+date+" "+slot+":00 Pacific capture status**\n"+scopes.map(s=>s.sport+(s.source?" ("+s.source+")":"")+": "+s.status.replaceAll("_"," ")).join("\n")+"\nLate research is not a morning snapshot. No extra paid requests.\nhttps://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/"+runId;
  const post=await client(d.webhookUrl+"?wait=true",{...opts,method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({content:content.slice(0,1900),allowed_mentions:{parse:[]}})});
  if(!post.ok)return "delivery_unconfirmed";const receipt=await post.json();if(!snow(receipt.id)||receipt.channel_id!==d.channelId)return "delivery_unconfirmed";
  await immutable(a,root+"-receipt.json",enc({kind:"capture_failure_alert_receipt_v1",date,slot,platform,runId,deliveryDigest:sha(enc(receipt.id))}));return "confirmed";
 }catch{return "delivery_unconfirmed";}
}
async function run(env,{clock=()=>new Date().toISOString(),make=archiveFrom,inspect=missing,capture=manual,send=notify}={}){
 const at=clock(),date=dayClock(dt(at)).date,slot=env.RECOVERY_SLOT,runId=env.GITHUB_RUN_ID;
 const out={kind:"public_late_recovery_v1",date,missedSlot:slot,startedAt:at,runId,scheduledCaptureVerified:false,originalSlot:null,paidRequests:0,rawRowsPublished:0};
 if(!authorized(env,at))return {...out,status:"outside_authorized_late_window"};
 const a=make(env),root="morning/late-recovery-v1/"+date+"/"+slot,claim=enc({at,runId});
 if(!await a.putIfAbsent(root+"/claim.json",claim))return {...out,status:"already_claimed"};
 if(!(await a.read(root+"/claim.json")).equals(claim))throw Error("claim_readback");
 const scopes=await inspect(a,date,slot,at),wanted=new Set(scopes.filter(s=>s.status==="missing_receipt").map(s=>s.platform+"/"+s.sport));
 out.scopes=scopes;out.recovery=null;
 if(wanted.size&&authorized(env,clock()))try{
  out.recovery=await capture({...env,MANUAL_CAPTURE_APPROVED:"true",MANUAL_CAPTURE_SPORT:"ALL",MANUAL_CAPTURE_PLATFORM:"Both"},{clock,make:()=>a,allowed:(p,s)=>authorized(env,clock())&&wanted.has(p+"/"+s)});
 }catch{out.recovery={status:"capture_failed_closed"};}
 out.alerts={};
 for(const platform of ["PrizePicks","Underdog"]){
  const failures=scopes.filter(s=>s.platform===platform&&!["verified_original_slot","verified_source_sample"].includes(s.status));
  out.alerts[platform]=await send(a,env,{date,slot,platform,scopes:failures,runId});
 }
 out.status=wanted.size?"late_recovery_evaluated":"no_missing_native_receipts";out.finishedAt=clock();
 await immutable(a,root+"/summary.json",enc(out));return out;
}
if(require.main===module)run(process.env).then(x=>{console.log(JSON.stringify(x));if(!["late_recovery_evaluated","no_missing_native_receipts","already_claimed"].includes(x.status)||x.recovery?.status==="capture_failed_closed"||Object.values(x.alerts??{}).some(s=>["route_unverified","delivery_unconfirmed"].includes(s)))process.exitCode=1;}).catch(()=>{console.error("Late recovery failed closed");process.exitCode=1;});
module.exports={authorized,missing,notify,run};
