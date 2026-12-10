"use strict";
// Additional Discord servers (owner direction Dec 9, 2026): read-only, exact server and channel allowlists, inactive
// until the owner supplies IDs and confirms permission. External offers/recommendations are research evidence only,
// independently verified before use, never substitutes for our models. No posting, no admin permissions, no raw
// message content in logs; content would go only to the restricted archive.
const snow=x=>typeof x==="string"&&/^\d{17,20}$/.test(x);
function allowlist(raw){
 if(!raw||!String(raw).trim())return {status:"not_configured",servers:[]};
 let x;try{x=JSON.parse(raw);}catch{return {status:"invalid_allowlist",servers:[]};}
 if(!Array.isArray(x)||x.length>10)return {status:"invalid_allowlist",servers:[]};
 const servers=[];
 for(const s of x){
  if(!s||!snow(s.guildId)||!Array.isArray(s.channelIds)||!s.channelIds.length||s.channelIds.length>20||!s.channelIds.every(snow)||new Set(s.channelIds).size!==s.channelIds.length)return {status:"invalid_allowlist",servers:[]};
  if(s.ownerConfirmed!==true||typeof s.confirmedAt!=="string")return {status:"owner_confirmation_missing",servers:[]};
  servers.push({guildId:s.guildId,channelIds:[...s.channelIds]});
 }
 return {status:"configured",servers};
}
// Only allowlisted channels in their stated server; anything else is refused before any request.
function authorized(list,guildId,channelId){return list.servers.some(s=>s.guildId===guildId&&s.channelIds.includes(channelId));}
module.exports={allowlist,authorized};
if(require.main===module){const l=allowlist(process.env.DISCORD_EXTERNAL_SOURCES);console.log(JSON.stringify({status:l.status,servers:l.servers.length,channels:l.servers.reduce((n,s)=>n+s.channelIds.length,0),collectionActive:false}));}
