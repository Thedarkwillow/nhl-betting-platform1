"use strict";
// Optional, owner-configured sport destinations. No actual channel IDs belong in source.
// Pure helpers: delivery integration must verify guild/channel type and legacy ledger claims first.
const SPORTS=Object.freeze(["NFL","NHL","NBA"]);
const KEYS=Object.freeze([...SPORTS,"results"]);
const snow=x=>typeof x==="string"&&/^\d{17,20}$/.test(x);
function parseRoutes(raw,existing=[],tier="goblin"){
 if(raw==null||raw==="")return {status:"legacy",routes:null};
 let v;try{v=JSON.parse(raw);}catch{return {status:"invalid_"+tier+"_routes",routes:null};}
 if(!v||Array.isArray(v)||typeof v!=="object"||Object.keys(v).sort().join(",")!==[...KEYS].sort().join(",")||
   !KEYS.every(k=>snow(v[k]))||new Set(KEYS.map(k=>v[k])).size!==KEYS.length||
   KEYS.some(k=>existing.includes(v[k])))return {status:"invalid_"+tier+"_routes",routes:null};
 return {status:"configured",routes:Object.fromEntries(KEYS.map(k=>[k,v[k]]))};
}
// Activation is all-or-nothing: a partial verification cannot cause a route fallback and duplicate sends.
function activateRoutes(config,verification,tier="goblin"){
 if(config.status!=="configured")return config;
 if(!KEYS.every(k=>verification?.[k]==="verified"))return {status:tier+"_routes_unverified",routes:null};
 return {status:"verified",routes:config.routes};
}
// The immutable message ID is never changed here. The integration must check prior claims against the
// legacy channel and the new destination before reserving, and fail closed on unconfirmed legacy claims.
function selectRoute(item,active,tier="goblin"){
 if(item?.dest!==tier+"Watchlist")return {status:"unrelated"};
 if(active.status==="legacy")return item.deliveryType==="incompleteContextResearch"?{status:"blocked"}:{status:"legacy",id:item.id};
 if(active.status!=="verified")return {status:"blocked"};
 if(item.deliveryType==="watchlistTest"&&item.testSport!==undefined){
  const key=item.testSport;
  if(!SPORTS.includes(key)||item.members!==undefined)return {status:"blocked"};
  return {status:"routed",key,channel:active.routes[key],id:item.id};
 }
 if(item.deliveryType==="watchlistRecord"||item.deliveryType==="watchlistTest")return {status:"routed",key:"results",channel:active.routes.results,id:item.id};
 if(!["watchlistBatch","incompleteContextResearch"].includes(item.deliveryType)||!Array.isArray(item.members)||!item.members.length)return {status:"blocked"};
 if(item.deliveryType==="incompleteContextResearch"&&(item.members.length!==1||item.members[0]?.researchContext!=="incomplete"||item.platform!=="PrizePicks"))return {status:"blocked"};
 const sport=item.members[0]?.sport;
 if(!SPORTS.includes(sport)||!item.members.every(m=>m?.sport===sport&&(m.tier??"goblin")===tier))return {status:"blocked"};
 return {status:"routed",key:sport,channel:active.routes[sport],id:item.id};
}
module.exports={SPORTS,KEYS,parseRoutes,activateRoutes,selectRoute};
