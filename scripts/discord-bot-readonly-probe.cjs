"use strict";
// Counts/status only. No writes to Discord, no raw messages in logs.
async function probeDiscord(env,client){
 const names=["prizepicks-props","prizepicks-suggestions","underdog-props","underdog-suggestions"];
 const report={kind:"discord_bot_readonly_probe_v1",status:"unverified",routes:{},messagesSent:0,rawMessagesLogged:0,paidRequests:0};
 const snow=x=>typeof x==="string"&&/^\d{17,20}$/.test(x);
 const token=env.DISCORD_BOT_TOKEN,guild=env.PROJECT_DISCORD_GUILD_ID;
 if(typeof token!=="string"||!token.trim()){report.status="bot_token_missing";return report;}
 let routes;try{routes=JSON.parse(env.PROJECT_DISCORD_PLATFORM_ROUTES??"");}catch{report.status="route_config_invalid";return report;}
 if(!snow(guild)||!routes||typeof routes!=="object"||Array.isArray(routes)||names.some(n=>!snow(routes[n]?.channelId))||new Set(names.map(n=>routes[n].channelId)).size!==names.length){report.status="route_config_invalid";return report;}
 async function get(path){try{const opts={method:"GET",headers:{Authorization:"Bot "+token,Accept:"application/json"},redirect:"error"};if(typeof AbortSignal!=="undefined"&&typeof AbortSignal.timeout==="function")opts.signal=AbortSignal.timeout(15000);const res=await client("https://discord.com/api/v10"+path,opts);if(!res.ok)return {status:res.status};return {status:200,body:await res.json()};}catch{return {status:"transport_error"};}}
 const user=await get("/users/@me");report.authentication=user.status;
 if(user.status!==200||user.body?.bot!==true||!snow(user.body?.id)){report.status="bot_authentication_unverified";return report;}
 for(const name of names){const id=routes[name].channelId,ch=await get("/channels/"+id);
 if(ch.status!==200||ch.body?.id!==id||ch.body?.guild_id!==guild||ch.body?.type!==0){report.routes[name]={channelVerified:false,http:ch.status};continue;}
 const msg=await get("/channels/"+id+"/messages?limit=1"),valid=msg.status===200&&Array.isArray(msg.body)&&msg.body.length<=1&&msg.body.every(x=>x.channel_id===id);
 report.routes[name]={channelVerified:true,historyReadable:valid,http:msg.status,contentEvidence:valid?(msg.body.length===0?"empty_channel":msg.body.some(x=>typeof x.content==="string"&&x.content.length>0)?"nonempty_text_read":"no_text_in_sample"):"unverified"};}
 report.status=names.every(n=>report.routes[n]?.historyReadable)?"all_four_channels_readable":"channel_access_incomplete";return report;
}
module.exports={probeDiscord};
if(require.main===module){const t=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date());const [h,m]=t.split(":").map(Number),v=h*60+m;if((v>=350&&v<=460)||(v>=530&&v<=640)){console.log(JSON.stringify({status:"protected_window_skip"}));process.exitCode=1;}else probeDiscord(process.env,fetch).then(x=>{console.log(JSON.stringify(x));if(x.status!=="all_four_channels_readable")process.exitCode=1;}).catch(()=>{console.log(JSON.stringify({status:"probe_failed"}));process.exitCode=1;});}
