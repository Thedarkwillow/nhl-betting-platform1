"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const F=require("../src/nfl-watchlist-full-context.cjs");
const at="2026-12-20T16:40:00Z",start="2026-12-20T18:00:00Z",now=Date.parse("2026-12-20T17:00:00Z"),sourceDigest="a".repeat(64);
const offer={offerId:"p1",tier:"goblin",side:"Higher",market:"receiving_yards",line:9.5,startAt:start,team:"JAX",opponent:"HOU"};
const publicRow={sport:"NFL",tier:offer.tier,side:offer.side,market:offer.market,line:offer.line,team:"JAC",opponent:"HOU",sourceDigest,observedAt:at,gameStartAt:start,contextResearch:{score:.7}};
const complete={kind:F.KIND,asOf:at,status:"complete",checks:Object.fromEntries(F.FACTORS.map(k=>[k,"verified"])),reasons:[],score:.7,researchOnly:true,calibrated:false,modelApproved:false};
function packet(rows){
 const p={kind:"restricted_multisport_board_model_v1",platform:"PrizePicks",sport:"NFL",sourceDigest,observedAt:at,evaluatedAt:at,retrospectiveOnly:true,prospectiveFreeze:false,calibrated:false,rows};
 const bytes=Buffer.from(JSON.stringify(p));
 const result={platform:"PrizePicks",sport:"NFL",source:"partner-api.prizepicks.com",status:"evaluated",sourceDigest,observedAt:at,packetDigest:crypto.createHash("sha256").update(bytes).digest("hex")};
 return {bytes,result,proof:F.decodePacket(bytes,result,now)};
}
test("complete-context gate requires exact immutable packet and all factors including score",()=>{
 const {proof}=packet([{...offer,nflWatchlistContext:complete}]);
 assert.equal(F.matchProof(proof,publicRow,offer,now),null);
 for(const factor of F.FACTORS){
  const {proof}=packet([{...offer,nflWatchlistContext:{...complete,checks:{...complete.checks,[factor]:"missing"}}}]);
  assert.equal(F.matchProof(proof,publicRow,offer,now),"nfl_required_context_incomplete");
 }
 assert.equal(F.matchProof(proof,{...publicRow,line:10.5},offer,now),"nfl_context_exact_offer_missing");
 assert.equal(F.matchProof(proof,{...publicRow,contextResearch:{score:.8}},offer,now),"nfl_complete_context_score_unverified");
 assert.equal(F.matchProof(proof,publicRow,offer,now+31*60000),"nfl_context_stale_or_clock_invalid");
});
test("absent, tampered and duplicate proof cannot pass",async()=>{
 assert.equal(F.matchProof(null,publicRow,offer,now),"nfl_context_packet_missing");
 const {bytes,result}=packet([{...offer,nflWatchlistContext:complete}]);
 assert.throws(()=>F.decodePacket(Buffer.concat([bytes,Buffer.from(" ")]),result,now),/digest/);
 const duplicates=packet([{...offer,nflWatchlistContext:complete},{...offer,nflWatchlistContext:complete}]).proof;
 assert.equal(F.matchProof(duplicates,publicRow,offer,now),"nfl_context_exact_offer_missing");
 const date=t=>new Date(t).toISOString().slice(0,10);
 const proof=await F.readProofs({read:async()=>bytes},{results:[result]},now,date);
 assert.equal(F.matchProof(proof,publicRow,offer,now),null);
 assert.equal(await F.readProofs({read:async()=>Buffer.from("bad")},{results:[result]},now,date),null);
});
test("historical-only score is explicitly held even with verified live starter",()=>{
 const proof=F.assessment({}, {startingQBVerified:true,positiveParticipationVerified:true,offensiveLineVerified:true},at);
 assert.equal(proof.status,"hold");assert.ok(proof.reasons.includes("current_lineup_conditioned_workload_missing"));assert.ok(proof.reasons.includes("exact_all_tier_injury_effect_missing"));assert.ok(proof.reasons.includes("complete_context_rescore_missing"));
 assert.equal(proof.modelApproved,false);
});
