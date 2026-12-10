"use strict";
// Outbound Discord delivery with the existing bot token to an additional, owner-authorized server (Elite Strikers,
// PROP NEXUS channels). Disabled unless ELITE_STRIKERS_DISCORD holds exact IDs with ownerConfirmed=true AND
// ELITE_STRIKERS_ENABLED=1. Needs only View Channel, Send Messages, Embed Links (no Administrator, Manage Webhooks,
// Manage Messages or Manage Channels). Never reads messages. Separate claim ledger per server and destination in the
// restricted archive (reserve before send, confirm after). Personal-server webhooks are untouched.
// Content: research digests (counts only, no player-level or restricted Underdog data) to #new-props and
// #line-changes; #recommendations receives only independently qualified suggestions (none until a model qualifies).
const {createHash}=require("node:crypto");
const API="https://discord.com/api/v10",snow=x=>typeof x==="string"&&/^\d{17,20}$/.test(x);
const DESTS=["newProps","lineChanges","recommendations"];
const hash=x=>createHash("sha256").update(x).digest("hex");
function config(env){
 if(!env.ELITE_STRIKERS_DISCORD)return {status:"not_configured"};
 let c;try{c=JSON.parse(env.ELITE_STRIKERS_DISCORD);}catch{return {status:"invalid_config"};}
 if(!snow(c?.guildId)||!c.channels||!DESTS.every(d=>snow(c.channels[d]))||new Set(DESTS.map(d=>c.channels[d])).size!==3)return {status:"invalid_config"};
 if(c.ownerConfirmed!==true||typeof c.confirmedAt!=="string")return {status:"owner_confirmation_missing"};
 if(c.underdogPlayerLevelRightsConfirmed===true)return {status:"invalid_config",note:"player-level Underdog publication is not supported here"};
 return {status:env.ELITE_STRIKERS_ENABLED==="1"?"enabled":"configured_disabled",guildId:c.guildId,channels:{...c.channels}};
}
function route(e){
 if(e.kind==="suggestion"||e.kind==="qualification_lost"||e.kind==="qualified_line_change")return e.qualified===true||e.kind!=="suggestion"?"recommendations":null;
 if(["new_prop","alternate_tier","reposted_prop","removed_prop"].includes(e.kind))return "newProps";
 if(["line_change","price_change"].includes(e.kind))return "lineChanges";
 return null;
}
// Counts-only digest per destination and 3-hour Pacific block (stable id -> deduplicated by the claim ledger).
function digests(events,now){
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 const block=p.year+"-"+p.month+"-"+p.day+"T"+String(Math.floor(Number(p.hour)/3)*3).padStart(2,"0"),c={newProps:{},lineChanges:{}};
 for(const e of events){const d=route(e);if(d!=="newProps"&&d!=="lineChanges")continue;const k=(e.books?.[0]??"?")+" "+e.kind.replaceAll("_"," ");c[d][k]=(c[d][k]??0)+1;}
 return Object.entries(c).filter(([,v])=>Object.keys(v).length).map(([dest,v])=>({id:hash(JSON.stringify(["es_digest_v1",dest,block])),dest,
  content:"📋 **Research update — not a recommendation.** "+(dest==="newProps"?"New and reposted props":"Line changes")+" tracked this period: "+Object.entries(v).map(([k,n])=>n+" "+k).join(" · ")+". Collected and graded internally; no model is qualified yet."}));
}
async function api(client,token,method,path,body){
 for(let i=0;i<3;i++){
  const r=await client(API+path,{method,headers:{Authorization:"Bot "+token,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined,redirect:"error",signal:AbortSignal.timeout(15000)});
  if(r.status===429){const j=await r.json().catch(()=>({}));await new Promise(s=>setTimeout(s,Math.min(10000,1000*(Number(j.retry_after)||1))));continue;}
  return r;}
 return {status:429,ok:false};
}
async function verify(env,cfg,client=fetch){
 const token=env.DISCORD_BOT_TOKEN;if(!token)return {status:"bot_token_missing"};
 const me=await api(client,token,"GET","/users/@me");if(me.status!==200)return {status:"bot_authentication_failed"};
 const out={};for(const d of DESTS){const r=await api(client,token,"GET","/channels/"+cfg.channels[d]);const j=r.status===200?await r.json():null;
  out[d]=j&&j.id===cfg.channels[d]&&j.guild_id===cfg.guildId&&j.type===0?"verified":"unverified_http_"+r.status;}
 return {status:DESTS.every(d=>out[d]==="verified")?"all_destinations_verified":"destination_unverified",destinations:out};
}
// Reserve in the archive before posting; confirm after a receipt whose channel matches. Ambiguous outcomes are not resent.
async function deliver(a,env,cfg,items,client=fetch){
 const token=env.DISCORD_BOT_TOKEN,res={sent:0,alreadyClaimed:0,failed:0,byDest:{}};
 for(const it of items){const base="morning/discord-bot-ledger/"+cfg.guildId+"/"+it.dest+"/"+it.id;
  if(!await a.putIfAbsent(base+"-reserved.json",Buffer.from(JSON.stringify({at:new Date().toISOString()})+"\n"))){res.alreadyClaimed++;continue;}
  const r=await api(client,token,"POST","/channels/"+cfg.channels[it.dest]+"/messages",{content:it.content.slice(0,1900),allowed_mentions:{parse:[]}});
  const j=r.status===200?await r.json():null;
  if(!j||j.channel_id!==cfg.channels[it.dest]){res.failed++;continue;}
  await a.putIfAbsent(base+"-confirmed.json",Buffer.from(JSON.stringify({proof:hash(cfg.channels[it.dest]+"|"+j.id)})+"\n"));res.sent++;res.byDest[it.dest]=(res.byDest[it.dest]??0)+1;}
 return res;
}
module.exports={config,route,digests,verify,deliver,DESTS};
if(require.main===module)(async()=>{
 const mode=process.env.ES_MODE??"verify",cfg=config(process.env);
 if(!["enabled","configured_disabled"].includes(cfg.status)){console.log(JSON.stringify({status:cfg.status,delivery:"inactive"}));return;}
 const v=await verify(process.env,cfg);console.log(JSON.stringify({verify:v}));
 if(v.status!=="all_destinations_verified"){process.exitCode=1;return;}
 if(mode==="verify")return;
 const {archiveFrom}=require("./morning-board-identity-join.cjs"),a=archiveFrom(process.env);
 if(mode==="test"){const run=process.env.GITHUB_RUN_ID??"local";
  const items=DESTS.map(d=>({id:hash(JSON.stringify(["es_test_v1",d,run])),dest:d,content:"🧪 **Test message** from Sports Research Bot for #"+({newProps:"new-props",lineChanges:"line-changes",recommendations:"recommendations"})[d]+". No live offer or prediction."}));
  console.log(JSON.stringify({mode,...await deliver(a,process.env,cfg,items)}));return;}
 if(mode==="deliver"){if(cfg.status!=="enabled"){console.log(JSON.stringify({status:"production_delivery_disabled"}));return;}
  console.log(JSON.stringify({status:"production_events_source_pending",note:"wire to the alert event builders after the owner confirms the test messages"}));}
})().catch(e=>{console.error(JSON.stringify({status:"discord_bot_destinations_failed",reason:String(e?.message||"error").replace(/[^a-z_ ]/gi,"").slice(0,60)}));process.exitCode=1;});
