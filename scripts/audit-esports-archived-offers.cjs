"use strict";
const {archiveFrom,sha}=require("./morning-board-identity-join.cjs");
const titles=["CS2","VALORANT","DOTA2","LOL","COD"];
const receipt={
 date:"2026-11-29",slot:"09",at:"2026-11-29T17:06:55.701Z",
 sourceDigest:"63be6bec9fca601346cdb40b1108d7b46590bb8c248b08f16994f8d08f124d7d",
 boards:{
  CS2:[150,"ede4e3d5cb6b2baac82b59a0dfa5c7e30d7c92085d06ec67e941be7208a33c10"],
  VALORANT:[35,"fe41990aaf9c9e7ee618965cba3ba536c9feecc558ce9ad4c6cedccc8c814abc"]
 },
 dotaDigest:"990e20fa6c2d72d9a5c9b75bb21d5fcbeb7d506890975a4d7c9c4db48d568ab5"
};
const legit=x=>typeof x==="string"&&/^[a-zA-Z0-9_.:-]{1,160}$/.test(x);
function scope(label){
 const x=typeof label==="string"?label.trim().replace(/\s+/g," "):"";
 if(/^(?:map|game)\s*[1-7]\s+kills$|^kills\s*\(?(?:map|game)\s*[1-7]\)?$/i.test(x))return "explicit_single_game_kills_label";
 if(/\bkills\b/i.test(x)&&!/headshot|assists|deaths/i.test(x))return "kills_other_or_unproven_scope";
 return "other_market";
}
function inspect(raw,sport,p=receipt){
 const [count,digest]=p.boards[sport];
 if(!Buffer.isBuffer(raw)||sha(raw)!==digest)throw Error("board_digest_mismatch");
 const d=JSON.parse(raw);
 if(d.kind!=="restricted_underdog_native_research_v1"||d.platform!=="Underdog"||
  d.source!=="https://api.underdogfantasy.com/v1/over_under_lines"||d.sport!==sport||
  d.date!==p.date||d.slot!==p.slot||d.at!==p.at||d.sourceDigest!==p.sourceDigest||d.trigger!=="push"||
  !Array.isArray(d.rows)||d.rows.length!==count||new Set(d.rows.map(r=>r.offerId)).size!==count||
  !d.rows.every(r=>legit(r.offerId)&&legit(r.providerPlayerId)&&legit(r.providerEventId)&&
   Number.isFinite(r.native?.threshold)&&Date.parse(r.native.startAt)>Date.parse(d.at)))
  throw Error("board_contract_mismatch");
 const counts={};
 for(const r of d.rows){
  const k=scope(r.native.displayMarket);
  counts[k]=(counts[k]??0)+1;
 }
 return {sport,status:"verified_original_archive_readback",offers:count,scopeLabels:counts,
  originalSourceIdentityMissing:d.rows.filter(r=>!r.identity).length,
  preexistingRosterMatches:d.identityResearch?.length??0,
  offerResultMatches:0,archiveDigest:digest};
}
async function audit(archive,p=receipt){
 const results=[];
 for(const sport of titles){
  if(!p.boards[sport]){
   results.push({sport,status:"no_original_offer_partition_in_pinned_snapshot",offers:null,offerResultMatches:0});continue;
  }
  const digest=p.boards[sport][1];
  const b=await archive.read("morning/"+p.date+"/"+p.slot+"/underdog-native/manual/"+sport+"-"+digest+".json");
  results.push(inspect(b,sport,p));
 }
 const b=await archive.read("morning/esports-shadow/dota2/kills/"+p.dotaDigest+".json");
 if(!Buffer.isBuffer(b)||sha(b)!==p.dotaDigest)throw Error("dota_digest_mismatch");
 const doc=require("./archive-dota-kills-shadow.cjs").validate(JSON.parse(b));
 return {kind:"esports_original_archive_scope_audit_v1",triggerProof:"pinned_deployment_capture_not_schedule",results,
  dotaFinalArchive:{games:doc.games.length,playerKillsRows:doc.games.length*10,archiveDigest:p.dotaDigest},
  providerRequests:0,paidRequests:0,rawRowsPublished:0};
}
if(require.main===module)audit(archiveFrom(process.env)).then(x=>console.log(JSON.stringify(x))).catch(()=>{
 console.error("Could not verify one or more pinned restricted archives");process.exitCode=1;
});
module.exports={inspect,scope,audit};
