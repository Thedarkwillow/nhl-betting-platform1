"use strict";
// Read existing independently verified original partner archives only. No direct NBA pulls.
const {readScheduled}=require("./independent-nhl-ranking-intake.cjs");
const {asOfIdentity}=require("./current-independent-identity.cjs");
const {fromPartner,exactOffers}=require("./morning-paper-research.cjs");
const dt=Date.parse;
const key=(event,player,market,period,line,side)=>JSON.stringify([String(event),String(player),market,period,line,side]);
function compare(native,secondary,sourceAt){
 const known=new Map(),conflicts=new Set();
 for(const o of native){
  if(!o.offerId||o.platform!=="PrizePicks"||o.sport!=="NBA"||!["standard","goblin","demon"].includes(o.tier))continue;
  for(const side of o.sides){
   const k=key(o.eventId,o.playerId,o.market,o.period,o.line,side.toLowerCase()),old=known.get(k);
   if(old&&old!==o.offerId)conflicts.add(k);else known.set(k,o.offerId);
  }
 }
 let eligible=0,matched=0,ambiguous=0;
 for(const r of secondary){
  if(r.book!=="prizepicks"||r.sport!=="NBA"||r.identityEvidenceAfterCapture!==false||Math.abs(dt(r.observedAt)-dt(sourceAt))>1800000||
   dt(sourceAt)+900000>=dt(r.startAt)||dt(r.observedAt)+900000>=dt(r.startAt))continue;
  const side=({over:"higher",under:"lower",higher:"higher",lower:"lower"})[String(r.side).toLowerCase()];
  if(!side)continue;eligible++;
  const k=key(r.nativeEventId,r.nativePlayerId,r.market,r.period,r.line,side);
  if(conflicts.has(k))ambiguous++;else if(known.has(k))matched++;
 }
 return {eligible,matched,ambiguous};
}
async function verify(a,date,slot,at,secondary,{load=readScheduled,identity=asOfIdentity}={}){
 const result={status:"no_verified_partner_nba_receipt",nativeRows:0,identityMatched:0,eligible:0,matched:0,ambiguous:0,appEntitlementVerified:false,oddsOriginalIdsAssigned:false};
 try{
  const p=await load(a,date,slot,at,"NBA");
  if(!p)return result;
  const obs=p.r.observedAt,rows=fromPartner("NBA",p.d.rows,obs,{allTiers:true}),context=await identity(a,obs);
  const native=exactOffers(rows,"NBA",context.events,obs);
  return {...result,status:"verified_partner_nba_archive_reconciled",nativeRows:p.d.rows.length,identityMatched:native.length,...compare(native,secondary,obs)};
 }catch{return {...result,status:"partner_nba_archive_or_identity_unverified"};}
}
module.exports={compare,verify};
