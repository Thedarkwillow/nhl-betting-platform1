"use strict";
// Shared verified team identity registry. canonicalTeam returns null for an unknown code rather than guessing.
const reg=require("../config/team-identity-registry.json");
function canonicalTeam(sport,code){
 const s=reg.sports[sport];if(!s||typeof code!=="string")return null;
 const c=code.trim().toUpperCase();
 if(s.canonical.includes(c))return c;
 const a=s.aliases[c];return a&&s.canonical.includes(a)?a:null;
}
function validate(){
 for(const [sport,s] of Object.entries(reg.sports)){
  if(new Set(s.canonical).size!==s.canonical.length)throw Error(sport+"_duplicate_canonical");
  for(const [k,v] of Object.entries(s.aliases)){
   if(s.canonical.includes(k))throw Error(sport+"_alias_shadows_canonical_"+k);
   if(!s.canonical.includes(v))throw Error(sport+"_alias_target_unknown_"+k);
   if(!s.sources?.[k])throw Error(sport+"_alias_without_source_"+k);
  }
 }
 return true;
}
module.exports={canonicalTeam,validate,registry:reg};
