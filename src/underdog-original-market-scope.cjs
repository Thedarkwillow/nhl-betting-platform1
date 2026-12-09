"use strict";
const {classify}=require("./operator-prop-research-scope.cjs");
const {isSport}=require("./morning-paper-calibration.cjs");
const approvedSports=new Set(["NBA","NFL","NHL"]);
const markets={
 NBA:{points:["Points","points"],rebounds:["Rebounds","rebounds"],assists:["Assists","assists"],
  pts_rebs_asts:["Pts + Rebs + Asts","pra"],three_points_made:["3-Pointers Made","threePointersMade"],
  rebs_asts:["Rebounds + Assists","ra"],pts_rebs:["Points + Rebounds","pr"],pts_asts:["Points + Assists","pa"],
  steals:["Steals","steals"],blocks:["Blocks","blocks"],turnovers:["Turnovers","turnovers"]},
 NHL:{shots:["Shots on Goal","sog"],points:["Points","points"],assists:["Assists","assists"],blocked_shots:["Blocked Shots","blockedShots"],
  hits:["Hits","hits"],saves:["Saves","saves"]}
};
function originalScope(sport,source,display){
 if(typeof source!=="string"||typeof display!=="string"||/^period_/i.test(source))return null;
 if(Object.hasOwn(markets,sport)){
  const x=Object.hasOwn(markets[sport],source)?markets[sport][source]:null;
  return x&&display===x[0]&&isSport(sport,x[1])?{market:x[1],period:"full_game"}:null;
 }
 if(sport==="NFL"){
  const c=classify({platform:"Underdog",sport,market:display,period:"full_game"});
  return c.status==="mapped_scope"?{market:c.market,period:c.segment}:null;
 }
 // Offer-side map labels only. Never use them to assign independent provider maps.
 // Dota 2 fantasy points: Underdog's official formula was verified 2026-12-09 (src/esports-fantasy-scoring.cjs);
 // label seen "Fantasy Points in Games N+M" (source fantasy_points_on_games_N_M). Exact listed games only.
 const fp=/^fantasy_points_on_games_([1-7](?:_[1-7])*)$/.exec(source);
 if(fp&&sport==="DOTA2"){const maps=fp[1].split("_").map(Number);if(display!=="Fantasy Points in Games "+maps.join("+"))return null;
  const c=classify({platform:"Underdog",sport,market:"Fantasy Points",period:"maps "+maps.join(" "),maps});
  return c.status==="mapped_scope"?{market:c.market,period:c.segment,maps,offerScopeOnly:true,formula:"underdog_moba_fantasy_v1"}:null;}
 const m=/^(kills|headshots)_on_maps_([1-7](?:_[1-7])*)$/.exec(source);
 // Dota 2 maps scope: explicit "Kills on Maps N+M" (labels seen 2026-12-08, run 48134923042).
 if(!m||!(["CS2","VALORANT"].includes(sport)||(sport==="DOTA2"&&m[1]==="kills")))return null;
 const maps=m[2].split("_").map(Number),label=m[1]==="kills"?"Kills":"Headshots";
 if(display!==label+" on Maps "+maps.join("+"))return null;
 const c=classify({platform:"Underdog",sport,market:label,period:"maps "+maps.join(" "),maps});
 return c.status==="mapped_scope"?{market:c.market,period:c.segment,maps,offerScopeOnly:true}:null;
}
function variantStatus(n){
 if(!Array.isArray(n?.sides)||n.sides.some(s=>typeof s.payoutMultiplier!=="number"||
  !Number.isFinite(s.payoutMultiplier)||s.payoutMultiplier<=0))return "missing_multiplier";
 if(n.lineType!=="balanced")return "unqualified_native_line_type";
 if(n.sides.length!==2||n.sides.some(s=>s.payoutMultiplier!==1))return "non_neutral_or_one_sided";
 return "neutral_two_sided";
}
module.exports={originalScope,approvedSports,variantStatus};
