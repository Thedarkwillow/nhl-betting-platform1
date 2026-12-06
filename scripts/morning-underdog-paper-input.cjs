"use strict";
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const {sha,token}=require("./morning-board-identity-join.cjs");
const {isSport}=require("../src/morning-paper-calibration.cjs");
const {originalScope,approvedSports,variantStatus}=require("../src/underdog-original-market-scope.cjs");
const dt=Date.parse,URL="https://api.underdogfantasy.com/v1/over_under_lines";
const hash=x=>/^[a-f0-9]{64}$/.test(x??"");
function offers(doc,clock,sport=doc.sport??"NFL",{allTiers=false}={}){
 if(!approvedSports.has(sport))return [];
 const rows=[],ids=new Set(),selections=new Set();
 for(const r of doc.rows){
  const n=r.native,e=r.identity;
  if(!e||!n||!r.scope||(!allTiers?n.lineType!=="balanced":typeof n.lineType!=="string"||!n.lineType||n.lineType.length>80)||!Number.isSafeInteger(n.threshold*2)||!Number.isFinite(n.threshold)||
   /^period_/i.test(n.sourceMarket??"")||typeof n.sourceMarket!=="string"||e.sport!==sport||
   !(dt(n.updatedAt)<=dt(doc.at)+2000&&dt(e.observedAt)===dt(doc.at)&&dt(n.startAt)===dt(e.startAt)&&dt(e.startAt)>dt(clock)+900000)||
   !Object.hasOwn(n,"expiresAt")||n.expiresAt!==null&&!(dt(n.expiresAt)>dt(clock)+120000)||
   ![r.offerId,r.providerPlayerId,r.providerEventId].every(token)||
   !Array.isArray(n.sides)||(!allTiers?n.sides.length!==2:n.sides.length<1||n.sides.length>2)||new Set(n.sides.map(s=>s.side)).size!==n.sides.length||
   new Set(n.sides.map(s=>s.id)).size!==n.sides.length||!n.sides.every(s=>token(s.id)&&(!allTiers?s.payoutMultiplier===1:typeof s.payoutMultiplier==="number"&&Number.isFinite(s.payoutMultiplier)&&s.payoutMultiplier>0)&&["higher","lower"].includes(s.side)))continue;
  const c=originalScope(sport,n.sourceMarket,n.displayMarket);
  if(c?.period!=="full_game"||c.market!==r.scope.market||r.scope.period!==c.period||!isSport(sport,c.market))continue;
  if(ids.has(r.offerId)||n.sides.some(s=>selections.has(s.id)))throw Error("invalid_underdog_duplicate_id");
  ids.add(r.offerId);for(const s of n.sides)selections.add(s.id);
  rows.push({offerId:r.offerId,providerPlayerId:r.providerPlayerId,providerEventId:r.providerEventId,identity:e,
   market:c.market,period:c.period,line:n.threshold,tier:allTiers&&variantStatus(n)!=="neutral_two_sided"?"native_variant":"standard",sides:allTiers?n.sides.map(s=>s.side==="higher"?"Higher":"Lower"):["Higher","Lower"],
   nativeOffer:{lineType:n.lineType,updatedAt:n.updatedAt,expiresAt:n.expiresAt,selections:n.sides.map(s=>({...s})),...(allTiers?{variantStatus:variantStatus(n)}:{})}});
 }
 return rows;
}
async function readUnderdogPaper(a,date,slot,clock,sport="NFL",{allTiers=false}={}){
 if(!approvedSports.has(sport))throw Error("invalid_underdog_sport");
 if(!sameSlot(clock,date,slot))throw Error("invalid_underdog_freeze_clock");
 const base=["morning",date,slot,"underdog-native","scheduled"].join("/");
 const raw=await a.read(base+"/"+sport+"-receipt.json",{missingOk:true});
 if(!raw)return null;
 const r=JSON.parse(raw.toString());
 if(r?.kind!=="underdog_scheduled_paper_input_v1"||r.date!==date||r.slot!==slot||r.sport!==sport||
   !hash(r.archiveDigest)||!hash(r.sourceDigest)||!Number.isSafeInteger(r.rows)||r.rows<=0||r.rows>25000||
   ![r.at,r.readbackAt].every(t=>sameSlot(t,date,slot))||!(dt(r.at)<=dt(r.readbackAt)&&dt(r.readbackAt)<=dt(clock))||
   dt(clock)-dt(r.at)>1800000)throw Error("invalid_underdog_receipt");
 const body=await a.read(base+"/"+sport+"-"+r.archiveDigest+".json",{missingOk:true});
 if(!body||sha(body)!==r.archiveDigest)throw Error("invalid_underdog_digest");
 const d=JSON.parse(body.toString());
 if(d?.kind!=="restricted_underdog_native_research_v1"||d.source!==URL||d.platform!=="Underdog"||d.sport!==sport||
  d.date!==date||d.slot!==slot||(d.trigger!=="schedule"&&!(d.trigger==="workflow_dispatch"&&d.triggerIdentification==="external_in_hour_dispatch"&&r.trigger===d.trigger&&r.triggerIdentification===d.triggerIdentification))||d.researchOnly!==true||d.appAvailabilityVerified!==false||
  d.at!==r.at||d.sourceDigest!==r.sourceDigest||!Number.isFinite(dt(d.httpDate))||Math.abs(dt(d.httpDate)-dt(d.at))>120000||
  !Array.isArray(d.rows)||d.rows.length!==r.rows)throw Error("invalid_underdog_board");
 return {obs:r.at,sourceDigest:r.archiveDigest,source:"scheduled_original_underdog_archive",requests:0,rows:offers(d,clock,sport,{allTiers})};
}
module.exports={readUnderdogPaper,offers};
