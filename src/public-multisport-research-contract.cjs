"use strict";
const sports=["NBA","NFL","NHL","CS2","VALORANT","DOTA2","LOL","COD"],dt=Date.parse;
function validate(d,now){
 if(d?.kind!=="public_multisport_board_model_research_v1"||d.ownerApprovedDerivedPartnerPublication!==true||
 d.externalPredictionFallback!==false||d.researchOnly!==true||d.modelApproved!==false||d.originalPlatformVerified!==false||d.calibrated!==false||
 d.prospectiveFreeze!==false||d.rawRowsPublished!==0||d.paidRequests!==0||d.providerRequests!==0||d.privateRepoUsed!==false||
 !Number.isFinite(dt(d.generatedAt))||dt(d.generatedAt)>now||!Array.isArray(d.rows)||d.rows.length>25000||!Array.isArray(d.coverage)||d.coverage.length!==16||!Array.isArray(d.results))throw Error("multisport_contract");
 const fields="sport platform source player market line tier side observedAt gameStartAt sourceDigest rawOutcomeMass model calibrated originalPlatformVerified positiveParticipationVerified researchOnly archivalOnly notRecommendation".split(" ").sort();
 for(const x of d.rows){
  if(JSON.stringify(Object.keys(x).sort())!==JSON.stringify(fields)||!sports.slice(0,3).includes(x.sport)||x.platform!=="PrizePicks"||x.source!=="partner-api.prizepicks.com"||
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
  if(!Array.isArray(d.oddsResearch)||d.oddsResearch.length>11)throw Error("odds_research_contract");
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  for(const x of d.oddsResearch){
   if(!x||x.source!=="The Odds API"||x.sport!=="NBA"||!["scheduled","manual"].includes(x.lane))throw Error("odds_research_contract");
   if(x.status==="source_or_model_receipt_unverified"){
    if(Object.keys(x).sort().join(",")!=="lane,source,sport,status")throw Error("odds_research_contract");
    continue;
   }
   if(Object.keys(x).sort().join(",")!=="archiveEvents,calibrated,lane,matchedEvents,modelApproved,modelRows,observedAt,originalPlatformVerified,source,sourceRows,sourceRun,sport"||
    !/^\d+$/.test(String(x.sourceRun??""))||!Number.isFinite(dt(x.observedAt))||dt(x.observedAt)>dt(d.generatedAt)||
    ![x.archiveEvents,x.sourceRows,x.matchedEvents,x.modelRows].every(count)||x.archiveEvents>200||x.matchedEvents>x.archiveEvents||x.modelRows>x.sourceRows||
    x.originalPlatformVerified!==false||x.modelApproved!==false||x.calibrated!==false)throw Error("odds_research_contract");
  }
 }
 return {t:dt(d.generatedAt)};
}
module.exports={validate};
