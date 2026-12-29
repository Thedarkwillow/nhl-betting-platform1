"use strict";
// Read approved, restricted normalized per-game tagged evidence only.
// There is intentionally no network collector or inferred play classification.
// The source adapter must supply independently reviewed rights and raw receipts.
const {createHash}=require("node:crypto"),M=require("../src/nba-pick-roll-defense.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex"),valid=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const dt=Date.parse,DAY=86400000,ROOT="morning/nba-tagged-pick-roll-defense-v1/";
async function read(a,at,{diagnostics={}}={}){
 const packets=[];
 for(let i=0;i<7;i++){
  const date=new Date(dt(at)-i*DAY).toISOString().slice(0,10),k=ROOT+date;
  const raw=await a.read(k+"/receipt.json",{missingOk:true});if(!raw)continue;
  const r=JSON.parse(raw);if(r.kind!=="restricted_nba_tagged_pick_roll_receipt_v1"||!valid(r.digest)||!Number.isFinite(dt(r.retainedAt)))throw Error("pnr_receipt");
  if(dt(r.retainedAt)>dt(at))continue;
  const b=await a.read(k+"/"+r.digest+".json");if(!b||sha(b)!==r.digest)throw Error("pnr_packet_digest");
  const d=M.validate(JSON.parse(b));if(!(dt(d.observedAt)<=dt(r.retainedAt)))throw Error("pnr_packet_clock");
  const [source,rights]=await Promise.all([a.read(k+"/raw-"+d.rawSourceSha256+".json"),a.read(k+"/rights-"+d.rightsReceiptSha256+".json")]);
  if(!source||sha(source)!==d.rawSourceSha256||!rights||sha(rights)!==d.rightsReceiptSha256)throw Error("pnr_source_or_rights_digest");
  const permission=JSON.parse(rights);
  if(permission.kind!=="restricted_nba_play_type_rights_receipt_v1"||permission.approvedForRestrictedModelResearch!==true||permission.explicitTaggedDefenseAllowed!==true||!Number.isFinite(dt(permission.reviewedAt))||!(dt(permission.reviewedAt)<=dt(d.observedAt))||!["Sportradar Synergy","owner-authorized tagged possession provider"].includes(permission.provider))throw Error("pnr_rights_contract");
  // The restricted normalized envelope must be directly represented in
  // the source adapter's readback; provider raw is retained by that adapter.
  const normalized=JSON.parse(source);
  if(normalized.kind!=="verified_explicit_nba_play_type_adapter_v1"||normalized.provider!==permission.provider||normalized.explicitTagsVerified!==true||JSON.stringify(normalized.games)!==JSON.stringify(d.games))throw Error("pnr_source_replay");
  packets.push({doc:d,digest:r.digest,retainedAt:r.retainedAt});
 }
 diagnostics.nbaPickRollVerifiedPackets=packets.length;
 diagnostics.nbaPickRollDisposition=packets.length?"verified_tagged_archive":"no_authorized_tagged_archive";
 return M.lookup(packets,at);
}
module.exports={read};
