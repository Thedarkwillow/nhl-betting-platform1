"use strict";
// Outbound connectivity only. No offers, model data, or credentials in public logs.
const {createHash}=require("node:crypto");
const routes=["new-props","line-changes","recommendations"];
const snow=x=>typeof x==="string"&&/^\d{17,20}$/.test(x);
function config(env){
 const personal=env.PROJECT_DISCORD_GUILD_ID;
 if(!snow(personal))return {status:"personal_guild_unverified"};
 let d;try{d=JSON.parse(env.ELITE_STRIKERS_DISCORD_ROUTES||"");}catch{return {status:"routes_unconfigured"};}
 if(!d||typeof d!=="object"||Array.isArray(d)||Object.keys(d).sort().join(",")!=="channels,guildId,ownerConfirmed"||d.ownerConfirmed!==true||!snow(d.guildId)||d.guildId===personal||!d.channels||Object.keys(d.channels).sort().join(",")!==[...routes].sort().join(",")||routes.some(r=>!snow(d.channels[r]))||new Set(routes.map(r=>d.channels[r])).size!==3)return {status:"invalid_routes"};
 if(typeof env.DISCORD_BOT_TOKEN!=="string"||!env.DISCORD_BOT_TOKEN.trim())return {status:"bot_token_missing"};
 return {status:"configured",guildId:d.guildId,channels:d.channels};
}
function protectedWindow(now){
 const s=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(now));
 const [h,m]=s.split(":").map(Number),v=h*60+m;
 return (v>=350&&v<=460)||(v>=530&&v<=640);
}
async function run(env,{mode="probe",client=fetch,now=Date.now}={}){
 const result={kind:"elite_strikers_outbound_connectivity_v1",status:"unverified",routes:{},messagesSent:0,rawRowsPublished:0,paidRequests:0};
 const finish=status=>({...result,status});
 if(!["probe","test_routes"].includes(mode))return finish("unsupported_mode");
 if(protectedWindow(now()))return finish("protected_window_skip");
 const d=config(env);if(d.status!=="configured")return finish(d.status);
 if(mode==="test_routes"&&(!/^\d+$/.test(env.GITHUB_RUN_ID||"")||env.GITHUB_RUN_ATTEMPT!=="1"))return finish("manual_first_attempt_required");
 const headers={Authorization:"Bot "+env.DISCORD_BOT_TOKEN,Accept:"application/json"};
 async function request(path,body){
  try{const response=await client("https://discord.com/api/v10"+path,{method:body?"POST":"GET",headers:{...headers,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:"error",signal:AbortSignal.timeout(12000)});
   if(!response.ok)return {http:response.status};
   return {http:response.status,body:await response.json()};
  }catch{return {http:"transport_unconfirmed"};}
 }
 const bot=await request("/users/@me");
 result.authentication=bot.http;
 if(bot.http!==200||bot.body?.bot!==true||!snow(bot.body?.id))return finish("bot_authentication_unverified");
 // Verify all three destination identities before any POST.
 for(const route of routes){
  const id=d.channels[route],r=await request("/channels/"+id);
  result.routes[route]={channelVerified:r.http===200&&r.body?.id===id&&r.body?.guild_id===d.guildId&&r.body?.type===0,http:r.http};
 }
 if(!routes.every(r=>result.routes[r].channelVerified))return finish("destination_verification_failed");
 if(mode==="probe")return finish("all_three_destinations_verified");
 // A manual test only. No retries on ambiguous or denied sends; reruns are blocked.
 for(const route of routes){
  if(protectedWindow(now()))return finish("protected_window_partial");
  const id=d.channels[route];
  const content="Prop Nexus setup test — "+route+". Connection check only; no live prop or recommendation.";
  const nonce=createHash("sha256").update(env.GITHUB_RUN_ID+"|"+route).digest("hex").slice(0,24);
  const r=await request("/channels/"+id+"/messages",{content,nonce,enforce_nonce:true,allowed_mentions:{parse:[]}});
  const confirmed=(r.http===200||r.http===201)&&snow(r.body?.id)&&r.body?.channel_id===id&&r.body?.author?.id===bot.body.id&&r.body?.content===content;
  Object.assign(result.routes[route],{sendHttp:r.http,deliveryConfirmed:confirmed});
  if(!confirmed)return finish("test_delivery_unconfirmed_stop");
  result.messagesSent++;
 }
 return finish("all_three_test_messages_confirmed");
}
module.exports={config,protectedWindow,run};
if(require.main===module)run(process.env,{mode:process.argv[2]||"probe"}).then(r=>{console.log(JSON.stringify(r));if(!["all_three_destinations_verified","all_three_test_messages_confirmed"].includes(r.status))process.exitCode=1;}).catch(()=>{console.log(JSON.stringify({status:"unexpected_failure"}));process.exitCode=1;});
