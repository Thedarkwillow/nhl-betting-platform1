"use strict";
// Restricted join core. Upstream independently verified offer, forecast, qualification and review receipts
// are mandatory; no public research report or tier hit-rate alone can generate an approval.
const {buildSuggestions}=require("../scripts/project-discord-suggestions.cjs");
const {GATES}=require("./model-qualification.cjs");
const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const rev=x=>typeof x==="string"&&/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(x);
const dt=Date.parse;
const offerKey=o=>JSON.stringify([o.book,o.sport,o.providerOfferId,o.eventId,o.playerId,o.marketId,o.scope,o.tier,o.line,o.side,o.gameStartAt]);
function qualify(q,o,m){
 return q?.qualified===true&&q.modelRevision===m.modelRevision&&rev(q.modelRevision)&&
  q.platform==="PrizePicks"&&q.tier==="goblin"&&String(q.sport).toLowerCase()===o.sport&&q.market===o.marketId&&
  q.slates>=GATES.slates&&Number.isSafeInteger(q.slates)&&q.rows>=GATES.rows&&Number.isSafeInteger(q.rows)&&
  Number.isFinite(q.calibrationError)&&q.calibrationError>=0&&q.calibrationError<=GATES.maxCalibrationError&&
  Number.isFinite(q.brier)&&Number.isFinite(q.historicalBrier)&&q.brier<q.historicalBrier&&
  Array.isArray(q.brierDiffVsHistorical?.ci95)&&q.brierDiffVsHistorical.ci95.length===2&&
  q.brierDiffVsHistorical.ci95.every(Number.isFinite)&&q.brierDiffVsHistorical.ci95[0]<=q.brierDiffVsHistorical.ci95[1]&&q.brierDiffVsHistorical.ci95[1]<0;
}
function produce({offers=[],forecasts=[],slices=[],reviews=[]}={},now){
 if(!Number.isFinite(now))throw Error("invalid_clock");
 const out={kind:"approved_individual_prop_research_v1",generatedAt:new Date(now).toISOString(),researchOnly:true,rows:[]};
 const unique=(xs,f)=>{const hit=xs.filter(f);return hit.length===1?hit[0]:null;};
 // Each input has an independently validated receipt digest. This function does not verify storage/authentication;
 // the caller must read back the exact restricted evidence and run its existing verifiers before invoking it.
 for(const o of offers){
  if(o?.book!=="prizepicks"||o.tier!=="goblin"||o.source!=="partner-api.prizepicks.com"||
   o.derivedPublicationAuthorized!==true||o.restricted===true||o.positiveParticipationVerified!==true||!digest(o.evidenceSha256))continue;
  const m=unique(forecasts,f=>f?.offerEvidenceSha256===o.evidenceSha256&&f.offerKey===offerKey(o));
  if(!m||!digest(m.calibrationEvidenceSha256)||!rev(m.modelRevision))continue;
  const q=unique(slices,s=>s?.evidenceSha256===m.calibrationEvidenceSha256&&qualify(s,o,m));
  if(!q||!Number.isFinite(dt(q.generatedAt))||dt(q.generatedAt)>now)continue;
  const a=unique(reviews,v=>v?.offerEvidenceSha256===o.evidenceSha256&&v.offerKey===offerKey(o)&&v.calibrationEvidenceSha256===m.calibrationEvidenceSha256&&v.modelRevision===m.modelRevision);
  if(!a||a.existingGatesPassed!==true||a.individualResearchEligible!==true||!digest(a.reviewEvidenceSha256))continue;
  out.rows.push({offer:o,model:m,qualification:a});
 }
 // Reuse the sender's complete freshness, provenance, label, and conflict checks; no gate bypass.
 const approved=buildSuggestions(out,now);
 const keys=new Set(approved.map(x=>JSON.stringify([x.base,x.line,x.side,x.offerEvidence,x.modelRevision,x.calibrationEvidence])));
 const kept=new Map();
 for(const x of out.rows){
  const o=x.offer,m=x.model,k=JSON.stringify([JSON.stringify([o.book,o.sport,o.eventId,o.playerId,o.marketId,o.scope,o.tier]),o.line,o.side,o.evidenceSha256,m.modelRevision,m.calibrationEvidenceSha256]);
  if(keys.has(k)&&!kept.has(k))kept.set(k,x);
 }
 out.rows=[...kept.values()];
 return out;
}
module.exports={produce,qualify,offerKey};
