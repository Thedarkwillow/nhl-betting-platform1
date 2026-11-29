"use strict";
// Input is a trusted adapter's read-back from restricted, immutable storage.
// Injury and projection inputs don't enter this positive confirmation channel.
const KIND="official_exact_pregame_lineup_confirmation_v1";
const RULES={NBA:new Set(["starter"]),NHL:new Set(["starting_goalie","confirmed_skater"]),
 NFL:new Set(["game_day_active"])};
const stamp=x=>typeof x==="string"&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN;
const team=x=>typeof x==="string"&&/^[A-Z]{2,4}$/.test(x);
const id=(sport,k,x)=>typeof x==="string"&&(sport==="NFL"?
 (k==="playerId"?/^00-\d{7}$/.test(x):/^20\d\d_\d{1,2}_[A-Z]{2,3}_[A-Z]{2,3}$/.test(x)):
 /^\d+$/.test(x)&&Number.isSafeInteger(Number(x))&&Number(x)>0);
function officialUrl(sport,url){
 try{
  const u=new URL(url);
  if(u.protocol!=="https:"||u.port||u.username||u.password||u.pathname==="/")return false;
  const root={NBA:"nba.com",NHL:"nhl.com",NFL:"nfl.com"}[sport];
  return u.hostname===root||u.hostname.endsWith("."+root);
 }catch{return false;}
}
function confirm(target,rows,asOf){
 const no=reason=>({confirmed:false,role:null,status:"unknown",reason,injuryOrProjectionUsed:false});
 const t=stamp(asOf),s=stamp(target?.startAt),sport=target?.sport,rules=RULES[sport];
 if(!(rules instanceof Set)||!id(sport,"eventId",target.eventId)||!id(sport,"playerId",target.playerId)||
   !team(target.team)||!team(target.opponent)||target.team===target.opponent||
   ![t,s].every(Number.isFinite)||t>=s||!Array.isArray(rows))return no("invalid_event_identity_or_pregame_cutoff");
 const exact=rows.filter(x=>{
  if(x?.kind!==KIND||x.sport!==sport||x.eventId!==target.eventId||x.team!==target.team||
     x.opponent!==target.opponent||stamp(x.startAt)!==s||!id(sport,"playerId",x.playerId)||
     !rules.has(x.role)||!["confirmed","withdrawn"].includes(x.status)||
     x.immutableReadbackVerified!==true||x.explicitOfficialEventClaimVerified!==true||
     !/^[a-f0-9]{64}$/.test(x.sourceSha256||"")||!officialUrl(sport,x.sourceUrl))return false;
  const a=stamp(x.observedAt),b=stamp(x.retainedAt);
  return Number.isFinite(a)&&Number.isFinite(b)&&a<=b&&b<=t&&t-a<=4*3600000;
 });
 const latest=[...exact].sort((a,b)=>stamp(b.observedAt)-stamp(a.observedAt));
 // Conflicting official named starters for a goalie slot cannot confirm both.
 // A replacement requires an explicit withdrawal of the prior confirmation.
 const goalie=new Map();
 for(const x of latest.filter(x=>x.role==="starting_goalie")){
  const y=goalie.get(x.playerId);
  if(!y)goalie.set(x.playerId,x);
  else if(stamp(y.observedAt)===stamp(x.observedAt)&&y.status!==x.status)
   return no("conflicting_official_confirmation");
 }
 if([...goalie.values()].filter(x=>x.status==="confirmed").length>1)
  return no("conflicting_goalie_starters");
 const found=latest.filter(x=>x.playerId===target.playerId);
 if(!found.length||found[0].status!=="confirmed")return no("no_current_positive_confirmation");
 if(found.some(x=>stamp(x.observedAt)===stamp(found[0].observedAt)&&
    (x.status!==found[0].status||x.role!==found[0].role)))return no("conflicting_official_confirmation");
 return {confirmed:true,role:found[0].role,status:"confirmed",sourceUrl:found[0].sourceUrl,
  sourceSha256:found[0].sourceSha256,observedAt:found[0].observedAt,injuryOrProjectionUsed:false};
}
module.exports={KIND,confirm};
