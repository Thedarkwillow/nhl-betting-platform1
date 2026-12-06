"use strict";
// Separate secondary-source ledger. No native offer or tier assertions.
const {immutable,sha}=require("./morning-board-identity-join.cjs");
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const dt=Date.parse,bytes=x=>Buffer.from(JSON.stringify(x)+"\n"),digest=x=>/^[a-f0-9]{64}$/.test(x??"");
const read=async(a,k)=>{const b=await a.read(k,{missingOk:true});return b?JSON.parse(b):null;};
function eligible(row,doc,at){
 return row.sport==="NBA"&&["prizepicks","underdog"].includes(row.book)&&row.period==="full_game"&&
 row.originalOfferId===null&&row.tierVerified===false&&row.identityEvidenceAfterCapture===false&&
 row.identityProofs?.length>=2&&new Set(row.identityProofs).size>=2&&row.identityProofs.every(digest)&&
 row.observedAt===doc.observedAt&&dt(row.identityEvidenceAt)<=dt(doc.observedAt)&&
 dt(row.sourceUpdatedAt)<=dt(doc.observedAt)&&dt(doc.observedAt)<=dt(at)&&dt(at)-dt(doc.observedAt)<=1800000&&
 dt(at)+900000<Math.min(dt(row.startAt),dt(doc.event.commence_time))&&
 ["higher","lower","over","under","Higher","Lower","Over","Under"].includes(row.side)&&
 Number.isFinite(row.statLine)&&Number.isFinite(row.line)&&row.nativeEventId!=null&&row.nativePlayerId!=null&&
 ["higher","lower","tie"].every(k=>Number.isFinite(row.shadowProbability?.[k])&&row.shadowProbability[k]>=0&&row.shadowProbability[k]<=1)&&
 Math.abs(Object.values(row.shadowProbability).reduce((a,b)=>a+b,0)-1)<1e-9;
}
async function retain(a,doc,rows,sourceDigest,{clock=()=>new Date().toISOString(),revision,sourceReceipt}={}){
 const at=clock(),date=doc.date,slot=doc.targetSlot;
 if(!digest(sourceDigest)||!/^[a-f0-9]{40}$/.test(revision??"")||doc.kind!=="restricted_odds_dfs_event_v1"||
 doc.source!=="The Odds API"||!sameSlot(doc.observedAt,date,slot)||!sameSlot(at,date,slot)||
 sourceReceipt?.sha256!==sourceDigest||sourceReceipt.observedAt!==doc.observedAt||
 !(dt(doc.observedAt)<=dt(sourceReceipt.readbackAt)&&dt(sourceReceipt.readbackAt)<=dt(at)))return {status:"not_eligible_for_prospective_threshold_freeze",rows:0};
 const base=["morning","odds-threshold-paper-v1",date,slot,"NBA",doc.event.id,sourceDigest].join("/");
 const old=await read(a,base+"/receipt.json");
 if(old){
  const b=await a.read(base+"/frames/"+old.digest+".json");
  if(!digest(old.digest)||!b||sha(b)!==old.digest)throw Error("invalid_threshold_receipt");
  const f=JSON.parse(b);
  if(f.sourceDigest!==sourceDigest||f.rows?.length!==old.rows||!sameSlot(old.readbackAt,date,slot)||!f.rows.every(r=>dt(r.asOf)<=dt(old.readbackAt)&&dt(old.readbackAt)+900000<dt(r.startAt)))throw Error("invalid_threshold_readback");
  return {status:"immutable_threshold_freeze_already_exists",rows:old.rows};
 }
 const selected=rows.filter(r=>eligible(r,doc,at)).map(r=>({...r,asOf:at,sourceDigest,originalOfferId:null,tier:"unclassified",tierVerified:false,prospectiveFreeze:true,operatorSettlementVerified:false,modelApproved:false}));
 if(!selected.length)return {status:"no_eligible_thresholds",rows:0};
 const f={kind:"restricted_odds_threshold_paper_v1",date,slot,asOf:at,sourceDigest,revision,source:"The Odds API",operatorOfferVerified:false,rows:selected};
 const b=bytes(f),d=sha(b);
 await immutable(a,base+"/frames/"+d+".json",b);
 const readbackAt=clock();
 if(!sameSlot(readbackAt,date,slot)||dt(readbackAt)-dt(doc.observedAt)>1800000||!selected.every(r=>dt(readbackAt)+900000<Math.min(dt(r.startAt),dt(doc.event.commence_time))))return {status:"threshold_pregame_readback_not_verified",rows:0};
 // Receipt is the immutable first successful freeze, never replace it.
 const receipt=bytes({kind:"odds_threshold_paper_receipt_v1",digest:d,readbackAt,rows:selected.length});
 if(!await a.putIfAbsent(base+"/receipt.json",receipt))return {status:"threshold_freeze_claimed_concurrently",rows:0};
 if(!Buffer.from(await a.read(base+"/receipt.json")).equals(receipt))throw Error("threshold_receipt_readback");
 return {status:"immutable_threshold_freeze_verified",rows:selected.length};
}
module.exports={eligible,retain};
