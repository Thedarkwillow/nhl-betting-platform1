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
 const m=/^(kills|headshots|assists|deaths|kills_plus_assists|last_hits|creep_score)_on_(map|maps|game|games)_([1-7](?:_[1-7])*)$/.exec(source);
 if(!m||!["CS2","VALORANT","DOTA2","LOL"].includes(sport)||(["CS2","VALORANT"].includes(sport)&&m[2].startsWith("game")))return null;
 const maps=m[3].split("_").map(Number),label={kills:"Kills",headshots:"Headshots",assists:"Assists",deaths:"Deaths",kills_plus_assists:"Kills + Assists",last_hits:"Last Hits",creep_score:"Creep Score"}[m[1]];
 const unit=m[2][0].toUpperCase()+m[2].slice(1);
 if(display!==label+" on "+unit+" "+maps.join("+")||(["map","game"].includes(m[2])&&maps.length!==1))return null;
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
