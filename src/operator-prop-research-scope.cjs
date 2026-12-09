"use strict";
const GRID=require("./nfl-market-registry.cjs");
const ICE=require("./nhl-market-registry.cjs");
const ESP=require("./esports-research-v1.cjs");

const key=x=>JSON.stringify(x);
const clean=s=>typeof s==="string"?s.trim().toLowerCase().replace(/[^a-z0-9]+/g," ").trim():"";
const full=k=>["full","full game","fullgame","game","fg"].includes(k);
const court=new Map(Object.entries({
 "points":"points","rebounds":"rebounds","assists":"assists","points rebounds assists":"pra","pra":"pra",
 "points rebounds":"pr","points assists":"pa","rebounds assists":"ra","blocks":"blocks","steals":"steals","turnovers":"turnovers",
 "2 pt made":"twoPointersMade","2 pointers made":"twoPointersMade","two pointers made":"twoPointersMade","2pm":"twoPointersMade",
 "2 pt attempted":"twoPointersAttempted","2 pointers attempted":"twoPointersAttempted","two pointers attempted":"twoPointersAttempted","2pa":"twoPointersAttempted",
 "field goals made":"fieldGoalsMade","fgm":"fieldGoalsMade","field goals attempted":"fieldGoalsAttempted","fga":"fieldGoalsAttempted",
 "3 pointers made":"threePointersMade","three pointers made":"threePointersMade","3 pt made":"threePointersMade","3pm":"threePointersMade",
 "3 pointers attempted":"threePointersAttempted","three pointers attempted":"threePointersAttempted","3 pt attempted":"threePointersAttempted","3pa":"threePointersAttempted",
 "free throws made":"freeThrowsMade","ftm":"freeThrowsMade","free throws attempted":"freeThrowsAttempted","fta":"freeThrowsAttempted",
 "personal fouls":"personalFouls","pf":"personalFouls"
}));
const esportNames=new Map([["kills","kills"],["assists","assists"],["deaths","deaths"],["headshots","headshotKills"],
 ["headshot kills","headshotKills"],["kills assists","killsPlusAssists"],["kills plus assists","killsPlusAssists"],
 ["creep score","creepScore"],["last hits","lastHits"]]);
const platformSet=new Set(["PrizePicks","Underdog"]);
const supported=new Set(["NBA","NFL","NHL",...Object.keys(ESP.TITLES)]);
function classify(offer){
 const {sport,platform,market:raw,period}=offer??{};
 if(!platformSet.has(platform)||!supported.has(sport)||!clean(raw)||!clean(period))return {status:"invalid_scope"};
 let market,segment;
 const p=clean(period),s=clean(raw);
 if(sport==="NFL"){
  const z=GRID.classifyMarket(platform.toLowerCase(),raw,{period,participants:offer.participantCount??1});
  if(z.status!=="recognized_research_only")return {status:z.reason??"unmapped_market"};
  return {status:z.comboValidationNeeded?"exact_components_required":"mapped_scope",market:z.marketId,segment:z.period};
 }
 if(sport==="NBA"){
  market=court.get(s);
  segment=GRID.classifyPeriod(period);
  if(segment&&!/^full_game$|^quarter_[1-4]$|^half_[12]$/.test(segment))segment=null;
 }else if(sport==="NHL"){
  market=ICE.resolveMarket(raw);
  if(full(p))segment="full_game";
  else{
   const m=/^(?:period |p)([1-3])$|^([1-3])(?:p|(?:st|nd|rd) period)$/.exec(p);
   if(m)segment="period_"+(m[1]||m[2]);
  }
  if(ICE.MARKETS[market]?.kind==="combo")return {status:"exact_components_required",market,segment:segment??null};
 }else{
  market=esportNames.get(s);
  // Underdog fantasy points for LoL and Dota 2 have a verified official formula (src/esports-fantasy-scoring.cjs);
  // other platforms' fantasy formulas are not assumed.
  if(s==="fantasy points"&&platform==="Underdog"&&(sport==="DOTA2"||sport==="LOL"))market="underdogFantasyPoints";
  if(market&&market!=="underdogFantasyPoints"&&!ESP.TITLES[sport].stats.includes(market))market=null;
  if(Array.isArray(offer.maps)&&offer.maps.length&&offer.maps.every((m,i,a)=>
   Number.isInteger(m)&&m>=1&&m<=7&&(!i||m>a[i-1]))&&
      p==="maps "+offer.maps.join(" "))segment=offer.maps.join("+");
  if(sport==="COD"&&(!clean(offer.edition)||!clean(offer.mode)))segment=null;
 }
 if(!market)return {status:"unmapped_market"};
 if(!segment)return {status:"unmapped_period",market};
 if((offer.participantCount??1)!==1)return {status:"exact_components_required",market,segment};
 return {status:"mapped_scope",market,segment};
}
// Private intake only. Accept already scoped results from the identity and settlement
// adapters. Counts are safe to publish. No IDs, lines, raw labels or probabilities.
function audit(offers){
 if(!Array.isArray(offers))throw Error("expected scoped offers");
 const groups=new Map();
 const add=(x,status)=>{x[status]=(x[status]??0)+1;};
 for(const offer of offers){
  const c=classify(offer);
  const group=key([platformSet.has(offer?.platform)?offer.platform:"unknown",supported.has(offer?.sport)?offer.sport:"unknown"]);
  const q=groups.get(group)??{offers:0,offeredSides:0,statuses:{},markets:new Map()};
  q.offers++;
  if(Array.isArray(offer?.sides))q.offeredSides+=new Set(offer.sides.filter(x=>x==="Higher"||x==="Lower")).size;
  add(q.statuses,c.status);
  if(c.market){
   const scope=key([c.market,c.segment??null,c.status]);
   q.markets.set(scope,(q.markets.get(scope)??0)+1);
  }
  groups.set(group,q);
 }
 return {kind:"operator_prop_research_scope_audit_v1",offerCount:offers.length,groups:[...groups].map(([k,q])=>{
  const [platform,sport]=JSON.parse(k);const {markets,...counts}=q;
  const recognizedScopes=[...markets].sort(([a],[b])=>a.localeCompare(b)).map(([k,offers])=>{
    const [market,segment,status]=JSON.parse(k);
    return {market,segment,status,offers};
  });
  return {platform,sport,...counts,recognizedScopes};
 }),notObserved:[...platformSet].flatMap(platform=>[...supported].filter(sport=>!groups.has(key([platform,sport]))).map(sport=>({platform,sport}))),
 completeBoardVerified:false,nativeStatsMatched:false,modelPromoted:false,rawRowsPublished:0};
}
module.exports={classify,audit};
