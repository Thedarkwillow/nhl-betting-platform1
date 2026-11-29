"use strict";
const fs=require("node:fs");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const keys=(o,expected)=>o&&typeof o==="object"&&Object.keys(o).sort().join(",")===expected.split(",").sort().join(",");
const id=x=>typeof x==="string"&&/^[1-9][0-9]{0,15}$/.test(x);
const pos=x=>Number.isSafeInteger(x)&&x>0;
const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
function validate(doc){
 if(!keys(doc,"kind,source,observedAt,games")||doc.kind!=="restricted_opendota_kills_sample_v1"||
   doc.source!=="https://api.opendota.com/api"||!pos(doc.observedAt)||doc.observedAt>8640000000000||
   !Array.isArray(doc.games)||doc.games.length<1||doc.games.length>3||
   new Set(doc.games.map(g=>g?.sourceGameId)).size!==doc.games.length)throw Error("invalid_dota_sample");
 for(const g of doc.games){
  if(!keys(g,"sourceGameId,competitionId,teamIds,startsAt,endsAt,players")||!id(g.sourceGameId)||!id(g.competitionId)||
     !pos(g.startsAt)||!pos(g.endsAt)||g.endsAt>doc.observedAt||g.endsAt-g.startsAt<600||
     !Array.isArray(g.teamIds)||g.teamIds.length!==2||!g.teamIds.every(id)||new Set(g.teamIds).size!==2||
     !Array.isArray(g.players)||g.players.length!==10||new Set(g.players.map(p=>p?.playerId)).size!==10||
     !g.players.every(p=>keys(p,"playerId,teamId,kills")&&id(p.playerId)&&g.teamIds.includes(p.teamId)&&Number.isSafeInteger(p.kills)&&p.kills>=0)||
     !g.teamIds.every(t=>g.players.filter(p=>p.teamId===t).length===5))throw Error("invalid_dota_game");
 }
 return doc;
}
async function persist(raw,archive){
 if(!Buffer.isBuffer(raw)||raw.length>100000)throw Error("invalid_dota_bytes");
 const doc=validate(JSON.parse(raw)),expected=sha(raw);
 await immutable(archive,"morning/esports-shadow/dota2/kills/"+expected+".json",raw);
 return {status:"restricted_digest_readback_verified",games:doc.games.length,playerKillsRows:doc.games.length*10,
  archiveDigest:expected,originalOffersMatched:0,rawRowsPublished:0,paidRequests:0};
}
// These records must already be independently reviewed and loaded from
// digest-pinned restricted artifacts, never constructed from names alone.
function joinKill(offer,bindings,doc){
 validate(doc);
 if(!["PrizePicks","Underdog"].includes(offer?.platform)||!offer.offerId||!offer.playerId||!offer.eventId||
   !digest(offer.sourceDigest)||offer.market!=="kills"||!Number.isFinite(offer.threshold)||offer.threshold<0||
   !pos(offer.observedAt)||!pos(offer.eventStartAt)||offer.observedAt>=offer.eventStartAt||
   !["single_game","game_1"].includes(offer.scope))return {status:"offer_scope_unverified"};
 const candidates=bindings.filter(b=>b.platform===offer.platform&&b.offerId===offer.offerId&&
   b.offerDigest===offer.sourceDigest&&b.operatorPlayerId===offer.playerId&&b.operatorEventId===offer.eventId&&
   b.eventStartAt===offer.eventStartAt&&digest(b.rosterEvidenceSha256)&&digest(b.eventEvidenceSha256)&&
   b.rosterEvidenceSha256!==b.offerDigest&&b.eventEvidenceSha256!==b.offerDigest);
 if(candidates.length!==1)return {status:"missing_or_ambiguous_reviewed_binding"};
 const b=candidates[0];
 if(offer.scope==="game_1"&&(b.ordinal!==1||!digest(b.ordinalEvidenceSha256)||b.ordinalEvidenceSha256===b.offerDigest))
   return {status:"independent_ordinal_missing"};
 const g=doc.games.find(x=>x.sourceGameId===b.sourceGameId&&x.competitionId===b.competitionId&&x.startsAt>offer.observedAt&&
   x.teamIds.includes(b.teamId)&&x.teamIds.includes(b.opponentId)&&b.teamId!==b.opponentId);
 const p=g?.players.find(x=>x.playerId===b.sourcePlayerId&&x.teamId===b.teamId);
 return p?{status:"matched_independent_stat",kills:p.kills,sourceGameId:g.sourceGameId}:{status:"verified_final_player_missing"};
}
if(require.main===module)(async()=>{
 const f=process.argv[2];
 if(!f||!fs.existsSync(f)){console.log(JSON.stringify({status:"no_eligible_dota_finals",rawRowsPublished:0,paidRequests:0}));return;}
 console.log(JSON.stringify(await persist(fs.readFileSync(f),archiveFrom(process.env))));
})().catch(()=>{console.error("Restricted Dota stat archive or digest readback failed");process.exitCode=1;});
module.exports={validate,persist,joinKill};
