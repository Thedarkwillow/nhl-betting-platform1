"use strict";
const sports=["NBA","NFL","NHL","CS2","VALORANT","DOTA2","LOL","COD"],dt=Date.parse;
const exact=(x,fields)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).sort().join(",")===[...fields].sort().join(",");
const count=x=>Number.isSafeInteger(x)&&x>=0;
function sample(x,extra=[],max=100000){
 return exact(x,["n","higher","lower","tie","mean",...extra])&&[x.n,x.higher,x.lower,x.tie].every(count)&&x.n<=max&&x.higher+x.lower+x.tie===x.n&&(x.n===0?x.mean===null:Number.isFinite(x.mean));
}
function validProfile(p){
 if(!exact(p,["windows","headToHead","seasons","streak","workload"])||!Array.isArray(p.windows)||p.windows.length!==4||!sample(p.headToHead)||!Array.isArray(p.seasons)||p.seasons.length>4)return false;
 if(!p.windows.every((x,i)=>x.limit===[5,10,15,20][i]&&sample(x,["limit"],x.limit))||!p.seasons.every(x=>/^20\d{2}$/.test(x.season)&&sample(x,["season"]))||new Set(p.seasons.map(x=>x.season)).size!==p.seasons.length)return false;
 if(p.streak!==null&&(!exact(p.streak,["outcome","n"])||!["higher","lower","tie"].includes(p.streak.outcome)||!count(p.streak.n)||p.streak.n<1||p.streak.n>100000))return false;
 return p.workload===null||(exact(p.workload,["unit","n","mean"])&&typeof p.workload.unit==="string"&&/^[a-zA-Z0-9_ -]{1,30}$/.test(p.workload.unit)&&count(p.workload.n)&&p.workload.n>=1&&p.workload.n<=10&&Number.isFinite(p.workload.mean)&&p.workload.mean>=0);
}
// Stable compact bit layout keeps named archival reports within the existing byte budget.
const contextFields=Object.freeze({
 features:Object.freeze(["positionShadow","teamMatchupShadow","shotZoneShadow","weatherShadow","rushEfficiencyShadow"]),
 components:Object.freeze(["incumbent","history","matchup","historical_workload","weather"]),
 missing:Object.freeze(["compatible_head_to_head","compatible_workload_history","verified_matchup_forecast","market_specific_shot_zone","positive_pregame_participation"])
});
function encodeContextMask(field,values){
 const allowed=contextFields[field];if(!allowed||!Array.isArray(values)||new Set(values).size!==values.length||values.some(k=>!allowed.includes(k)))throw Error("context_mask");
 return values.reduce((n,k)=>n|(1<<allowed.indexOf(k)),0);
}
function validContext(c){
 const mask=(value,field)=>count(value)&&value<(1<<contextFields[field].length);
 return exact(c,["status","score","rank","features","components","missing","availability"])&&
 ["unknown","out","doubtful","questionable","probable","available","active"].includes(c.availability)&&
 mask(c.features,"features")&&mask(c.components,"components")&&mask(c.missing,"missing")&&
 (c.status==="paper_challenger"?Number.isFinite(c.score)&&c.score>=0&&c.score<=1&&count(c.rank)&&c.rank>0&&c.rank<=50000&&(c.components&3)===3:
 ["withheld_official_status","withheld_unconfirmed_goalie"].includes(c.status)&&c.score===null&&c.rank===null);
}
function validate(d,now){
 if(d?.kind!=="public_multisport_board_model_research_v1"||d.ownerApprovedDerivedPartnerPublication!==true||
 d.externalPredictionFallback!==false||d.researchOnly!==true||d.modelApproved!==false||d.originalPlatformVerified!==false||d.calibrated!==false||
 d.prospectiveFreeze!==false||d.rawRowsPublished!==0||d.paidRequests!==0||d.providerRequests!==0||d.privateRepoUsed!==false||
 !Number.isFinite(dt(d.generatedAt))||dt(d.generatedAt)>now||!Array.isArray(d.rows)||d.rows.length>25000||!Array.isArray(d.coverage)||d.coverage.length!==16||!Array.isArray(d.results))throw Error("multisport_contract");
 const fields="sport platform source player market line tier side observedAt gameStartAt sourceDigest rawOutcomeMass model calibrated originalPlatformVerified positiveParticipationVerified researchOnly archivalOnly notRecommendation".split(" ").sort();
 for(const x of d.rows){
  if(!exact(x,[...fields,...(x.historyProfile===undefined?[]:["historyProfile"]),...(x.contextResearch===undefined?[]:["contextResearch"]),...(x.lineMovement===undefined?[]:["lineMovement"]),...(x.opponentProfile===undefined?[]:["opponentProfile"]),...(x.team===undefined?[]:["team","opponent"])])||(x.team!==undefined&&!(/^[A-Z0-9]{2,5}$/.test(x.team)&&/^[A-Z0-9]{2,5}$/.test(x.opponent??"")&&x.team!==x.opponent))||(x.lineMovement!==undefined&&!require("./board-line-movement.cjs").validMovement(x.lineMovement,x))||(x.opponentProfile!==undefined&&(x.team===undefined||!require("./opponent-allowed-profile.cjs").validOpponentProfile(x.opponentProfile)))||(x.contextResearch!==undefined&&!validContext(x.contextResearch))||(x.historyProfile!==undefined&&!validProfile(x.historyProfile))||!sports.slice(0,3).includes(x.sport)||x.platform!=="PrizePicks"||x.source!=="partner-api.prizepicks.com"||
   typeof x.player!=="string"||!x.player||x.player.length>100||/[\x00-\x1f<>]/.test(x.player)||typeof x.market!=="string"||!x.market||x.market.length>80||
   !["standard","goblin","demon"].includes(x.tier)||!["Higher","Lower"].includes(x.side)||!Number.isFinite(x.line)||
   !Number.isFinite(x.rawOutcomeMass)||x.rawOutcomeMass<0||x.rawOutcomeMass>1||! /^[a-f0-9]{64}$/.test(x.sourceDigest)||
   !(dt(x.observedAt)<=dt(d.generatedAt)&&dt(x.observedAt)+900000<dt(x.gameStartAt))||
   x.model!=="archived-tier-threshold-distribution-v1"||x.calibrated!==false||x.originalPlatformVerified!==false||x.positiveParticipationVerified!==false||
   x.researchOnly!==true||x.archivalOnly!==true||x.notRecommendation!==true)throw Error("derived_row_contract");
 }
 // Counts and fixed metadata only in the remaining report; no arbitrary nested raw rows.
 const forbidden=new Set(["rows","player","playerId","offerId","providerPlayerId","providerEventId","token","secret","native","identity"]);
 function audit(v){if(v&&typeof v==="object")for(const [k,x] of Object.entries(v)){if(forbidden.has(k))throw Error("restricted_report_field");audit(x);}}
 audit(d.results);audit(d.coverage);
 // Secondary provider reports are counts-only, with an explicit allowlist.
 if(d.oddsResearch!==undefined){
  if(!Array.isArray(d.oddsResearch)||d.oddsResearch.length>10)throw Error("odds_research_contract");
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  for(const x of d.oddsResearch){
   if(!x||x.source!=="The Odds API"||x.sport!=="NBA"||!["scheduled","manual"].includes(x.lane))throw Error("odds_research_contract");
   if(x.status==="source_or_model_receipt_unverified"){
    if(Object.keys(x).sort().join(",")!=="lane,source,sport,status")throw Error("odds_research_contract");
    continue;
   }
   const freezeStatuses=["not_eligible_for_prospective_threshold_freeze","no_eligible_thresholds","immutable_threshold_freeze_already_exists","threshold_pregame_readback_not_verified","threshold_freeze_claimed_concurrently","immutable_threshold_freeze_verified","threshold_archive_unverified"];
   if(x.thresholdFreezes!==undefined&&(!Array.isArray(x.thresholdFreezes)||x.thresholdFreezes.length>x.archiveEvents||x.thresholdFreezes.some(f=>!f||!exact(f,["status","rows"])||!freezeStatuses.includes(f.status)||!count(f.rows)||f.rows>x.sourceRows)))throw Error("threshold_freeze_contract");
   if(x.nativeCorroboration!==undefined&&(!Array.isArray(x.nativeCorroboration)||x.nativeCorroboration.length>x.archiveEvents||x.nativeCorroboration.some(f=>!exact(f,["status","nativeRows","identityMatched","eligible","matched","ambiguous","appEntitlementVerified","oddsOriginalIdsAssigned"])||!["no_verified_partner_nba_receipt","verified_partner_nba_archive_reconciled","partner_nba_archive_or_identity_unverified"].includes(f.status)||![f.nativeRows,f.identityMatched,f.eligible,f.matched,f.ambiguous].every(count)||f.identityMatched>f.nativeRows||f.matched+f.ambiguous>f.eligible||f.appEntitlementVerified!==false||f.oddsOriginalIdsAssigned!==false)))throw Error("native_corroboration_contract");
   if(Object.keys(x).filter(k=>!["thresholdFreezes","nativeCorroboration"].includes(k)).sort().join(",")!=="archiveEvents,calibrated,lane,matchedEvents,modelApproved,modelRows,observedAt,originalPlatformVerified,source,sourceRows,sourceRun,sport"||
    !/^\d+$/.test(String(x.sourceRun??""))||!Number.isFinite(dt(x.observedAt))||dt(x.observedAt)>dt(d.generatedAt)||
    ![x.archiveEvents,x.sourceRows,x.matchedEvents,x.modelRows].every(count)||x.archiveEvents>200||x.matchedEvents>x.archiveEvents||x.modelRows>x.sourceRows||
    x.originalPlatformVerified!==false||x.modelApproved!==false||x.calibrated!==false)throw Error("odds_research_contract");
  }
 }
 // Source-local movement must remain counts-only with explicit non-claims.
 if(d.movement!==undefined){
  const keys=["earlierRows","laterRows","comparable","scopeConflicts","earlierOnlyUnverified","laterOnlyObserved","lineChanged","tierChanged","sideChanged","multiplierChanged"];
  const day=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
  if(!Array.isArray(d.movement)||d.movement.length>16)throw Error("movement_contract");
  const seen=new Set();
  for(const x of d.movement){
   if(!exact(x,["platform","sport","earlierObservedAt","laterObservedAt","earlierDigest","laterDigest","comparison","counts","originalPlatformVerified","trueCloseVerified","removalsVerified"])||!["PrizePicks","Underdog"].includes(x.platform)||!sports.includes(x.sport)||seen.has(x.platform+"/"+x.sport)||x.comparison!=="first_and_last_observed_same_day"||x.originalPlatformVerified!==false||x.trueCloseVerified!==false||x.removalsVerified!==false||
    !/^[a-f0-9]{64}$/.test(x.earlierDigest??"")||!/^[a-f0-9]{64}$/.test(x.laterDigest??"")||x.earlierDigest===x.laterDigest||!(dt(x.earlierObservedAt)<dt(x.laterObservedAt)&&dt(x.laterObservedAt)<=dt(d.generatedAt))||day(x.earlierObservedAt)!==day(x.laterObservedAt)||day(x.laterObservedAt)!==day(d.generatedAt)||!exact(x.counts,keys)||!keys.every(k=>count(x.counts[k])))throw Error("movement_contract");
   const c=x.counts;
   if(c.earlierRows>25000||c.laterRows>25000||c.comparable+c.scopeConflicts+c.earlierOnlyUnverified!==c.earlierRows||c.comparable+c.scopeConflicts+c.laterOnlyObserved!==c.laterRows||["lineChanged","tierChanged","sideChanged","multiplierChanged"].some(k=>c[k]>c.comparable))throw Error("movement_counts");
   seen.add(x.platform+"/"+x.sport);
  }
 }
 return {t:dt(d.generatedAt)};
}
module.exports={validate,validProfile,encodeContextMask,contextFields};
