"use strict";
// Slate-level, shadow-only context for upcoming NFL games: defense-vs-position factors plus optional verified kickoff-weather flags.
// Nothing here changes a projection, a frozen prediction or a promoted model. Status is stated from the validation reports, not assumed.
const {currentFactors,MARKETS}=require("./position-defense-evaluation.cjs");
const mph=w=>Number.isFinite(w?.windMinMph)&&Number.isFinite(w?.windMaxMph)?(w.windMinMph+w.windMaxMph)/2:null;
// A flag is a description of conditions, never a numeric adjustment: the 2022-2025 replay found no demonstrable accuracy gain from weather.
function weatherFlags(w){
 if(!w)return {status:"no_verified_forecast",flags:[]};
 const wind=mph(w),f=[];
 if(wind!==null&&wind>=20)f.push("wind20Plus");else if(wind!==null&&wind>=15)f.push("wind15Plus");
 if(w.precipitationType==="wintry")f.push("wintry");else if(w.precipitationType==="rain")f.push("rain");
 if(Number.isFinite(w.temperatureF)&&w.temperatureF<=32)f.push("freezing");
 return {status:"verified_forecast",flags:f,windMph:wind,temperatureF:w.temperatureF??null,precipitationProbabilityPct:w.precipitationProbabilityPct??null,issuedAt:w.issuedAt??null};
}
function buildContext({games,history,weatherByGameId={},validation,asOf,horizonDays=8}){
 const t=Date.parse(asOf);if(!Number.isFinite(t))throw Error("asOf required");
 const completed=history.filter(r=>Date.parse(r.startAt)<t),factors={};
 for(const m of Object.keys(MARKETS))factors[m]=currentFactors(completed,m);
 const status=m=>{const v=validation?.markets?.[m];return !v||v.status!=="evaluated"?"unvalidated":(v.selectedMinusBaselineMae.ci95[1]<0&&v.multiplicityAdjusted.excludesZero?"validated_retrospective":"not_distinguishable_from_baseline");};
 const upcoming=games.filter(g=>Date.parse(g.startAt)>t&&Date.parse(g.startAt)<=t+horizonDays*864e5&&!g.completedScoreObserved).sort((a,b)=>Date.parse(a.startAt)-Date.parse(b.startAt));
 return {kind:"nfl_upcoming_context_shadow_v1",asOf,shadowOnly:true,projectionsChanged:false,
  note:"Context for review. No factor here is applied to a projection or pick; a market is only called validated if its multiplicity-adjusted holdout CI excludes zero.",
  marketValidation:Object.fromEntries(Object.keys(MARKETS).map(m=>[m,status(m)])),
  games:upcoming.map(g=>({gameId:g.gameId,startAt:g.startAt,home:g.home,away:g.away,weather:weatherFlags(weatherByGameId[g.gameId]),
   defenseVersusPosition:{[g.home]:opposingFactors(factors,g.away),[g.away]:opposingFactors(factors,g.home)}}))};
}
// Factors describing how the OPPOSING defense has treated each position (key: offense team).
function opposingFactors(factors,defense){const o={};for(const [m,byTeam] of Object.entries(factors))if(byTeam[defense])o[m]=byTeam[defense];return {facingDefense:defense,byMarket:o};}
module.exports={buildContext,weatherFlags};
