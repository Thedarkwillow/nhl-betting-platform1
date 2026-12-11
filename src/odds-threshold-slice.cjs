"use strict";
// Owner decision (2026-12-11 22:12 UTC, relayed by claude-esports, handoff ce-2026-12-11-prizepicks-nba-oddsapi-slice):
// score V1-V5 on PrizePicks-labelled NBA thresholds from The Odds API as a SEPARATE labelled slice. These are
// secondary-source thresholds from the immutable restricted ledger (morning/odds-threshold-paper-v1), never native
// PrizePicks offers: no native offer ID, tier, payout or settlement is asserted, and they are never pooled with native
// offers or published as verified offers. Shared by the challenger snapshot and the qualification report so keys agree.
const {createHash}=require("node:crypto");
const {lineHistoryFeatures,mass}=require("./morning-paper-calibration.cjs");
const PLATFORM="PrizePicks · Odds API threshold (secondary)",TIER="unclassified";
const dt=Date.parse;
const rowId=r=>JSON.stringify([r.book,r.nativeEventId,r.nativePlayerId,r.market,r.period,r.statLine]);
// Ledger rows (one per side) -> one offer per threshold, earliest immutable freeze kept.
function offers(rows){
 const kept=new Map();
 for(const r of rows){
  if(r?.book!=="prizepicks"||r.sport!=="NBA"||r.period!=="full_game"||r.operatorSettlementVerified!==false||r.tierVerified!==false||
   !Number.isFinite(r.statLine)||r.nativeEventId==null||r.nativePlayerId==null||!Number.isFinite(dt(r.asOf))||!Number.isFinite(dt(r.startAt)))continue;
  const k=rowId(r),o=kept.get(k);if(!o||dt(r.asOf)<dt(o.asOf))kept.set(k,r);
 }
 return [...kept.entries()].map(([k,r])=>({platform:PLATFORM,sport:"NBA",tier:TIER,secondarySource:true,
  offerId:"oddsapi-"+createHash("sha256").update(k).digest("hex").slice(0,24),market:r.market,line:r.statLine,
  playerId:String(r.nativePlayerId),eventId:String(r.nativeEventId),team:r.team??null,opponent:r.opponent??null,position:r.position??null,
  startAt:r.startAt,asOf:r.asOf,period:"full_game",sides:["Higher","Lower"],probability:r.shadowProbability}));
}
// Historical-frequency baseline exactly as the paper freeze computes it (last 20 prior appearances at this line,
// minimum 7), from finals archived before the offer's own freeze clock only. Null when history is insufficient.
function baseline(o,finals){
 const h=finals.filter(v=>v.sport==="NBA"&&v.market===o.market&&String(v.playerId)===o.playerId&&String(v.eventId)!==o.eventId&&
  dt(v.startAt)<dt(o.asOf)&&!(dt(v.availableAt)>dt(o.asOf))&&Number.isFinite(v.value)).sort((a,b)=>dt(b.startAt)-dt(a.startAt));
 if(h.slice(0,20).length<7)return null;
 return mass(lineHistoryFeatures(h,o.line).modelLast20,null,o.line);
}
module.exports={PLATFORM,TIER,rowId,offers,baseline};
