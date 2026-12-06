"use strict";
// Explicit, evidence-backed player aliases keyed to a stable roster playerId. No fuzzy matching.
const fs=require("node:fs"),path=require("node:path");
const file=path.join(__dirname,"..","config","nba-player-alias-registry.json");
const norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
function validEntry(e){
 return e&&e.sport==="NBA"&&typeof e.alias==="string"&&e.alias.length>2&&typeof e.canonicalName==="string"&&/^\d{3,10}$/.test(String(e.playerId))&&Number.isFinite(Date.parse(e.verifiedAt))
  &&Array.isArray(e.evidence)&&new Set(e.evidence.filter(v=>/^https:\/\//.test(v.url??"")&&v.shows).map(v=>v.source)).size>=2&&norm(e.alias)!==norm(e.canonicalName);
}
function load(doc=JSON.parse(fs.readFileSync(file,"utf8"))){
 if(doc.kind!=="nba_player_alias_registry_v1"||!Array.isArray(doc.entries))throw Error("invalid_alias_registry");
 const seen=new Set();
 for(const e of doc.entries){if(!validEntry(e))throw Error("invalid_alias_entry");const k=norm(e.alias);if(seen.has(k))throw Error("duplicate_alias");seen.add(k);}
 return doc.entries;
}
let cache=null;
// Returns the registered playerId for a provider spelling, or null. laterPath marks an explicitly later-identity research pass.
function lookup(sport,name,at,{laterPath=false,entries=null}={}){
 const list=entries??(cache??=load());
 const e=list.find(x=>x.sport===sport&&norm(x.alias)===norm(name));
 if(!e)return null;
 if(!laterPath&&!(Date.parse(at)>=Date.parse(e.verifiedAt)))return null;
 return {playerId:String(e.playerId),verifiedAt:e.verifiedAt,canonicalName:e.canonicalName};
}
module.exports={load,lookup,validEntry,norm};
