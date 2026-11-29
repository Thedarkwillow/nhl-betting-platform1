"use strict";
const {test,before}=require("node:test"),assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {replay,verify,receipt}=require("../scripts/replay-nfl-partner-history.cjs");
const {readDocs,ROOT}=require("../scripts/build-current-prop-nfl-rush-context.cjs");
const {COLUMNS,SOURCE}=require("../src/partner-prizepicks-board.cjs");
const at=receipt.observedAt, seasons=[2023,2024,2025,2026];
let items,positions;
before(()=>{
 items=readDocs(ROOT,seasons,{notAfter:at,allowMissing:true});
 positions=require("../research/independent-native/nfl-weekly-positions-2026.json");
});
const offer=(extra={})=>({projectionId:"offer",providerPlayerId:"provider-player",providerGameId:"provider-game",
 player:"Joe Burrow",position:"QB",team:"CIN",opponent:"NO",market:"Pass Yards",period:"Full",line:220.5,
 tier:"standard",offeredWagerTypes:"under_or_over",lineUpdatedAt:at,status:"pre_game",
 eventStartsAt:"2026-11-29T18:00:00Z",...extra});
test("pins the source receipt's bytes, columns, timestamp, count and unique offers",()=>{
 const blob=(rows)=>Buffer.from(JSON.stringify({kind:"original_partner_projection_snapshot_v1",source:SOURCE,sport:"NFL",
  observedAt:at,columns:COLUMNS,rows,nativeAppEntitlementVerified:false}));
 const fixture=COLUMNS.map(k=>offer()[k]??null), valid=blob([fixture]);
 const proof=(b,count)=>({...receipt,count,digest:createHash("sha256").update(b).digest("hex")});
 assert.equal(verify(valid,proof(valid,1))[0].projectionId,"offer");
 assert.throws(()=>verify(valid,receipt),/archive_digest_mismatch/);
 assert.throws(()=>verify(valid,proof(valid,2)),/archive_receipt_mismatch/);
 const duplicate=blob([fixture,fixture]);
 assert.throws(()=>verify(duplicate,proof(duplicate,2)),/archive_row_invalid/);
});
test("replays at the original capture cutoff and keeps conditional joins out of verified cards",()=>{
 const out=replay([offer(),offer({projectionId:"new",period:"1Q"}),offer({projectionId:"live",isLive:true}),
  offer({projectionId:"combo",combo:true})],at,items,positions);
 assert.deepEqual(out.archiveSeasons,[2024,2025,2026]);
 assert.deepEqual(out.missingCompletedSeasons,[2023]);
 assert.equal(out.games.matched,1);
 assert.equal(out.counts.candidate_history_and_cohort_unverified_id,1);
 assert.equal(out.counts.unsupported_market_or_period,1);
 assert.equal(out.counts.not_eligible_pregame_event,1);
 assert.equal(out.counts.combo_requires_exact_components,1);
 assert.equal(out.verifiedResearchCards,0);
 assert.equal(out.independentlyVerifiedPlayerIds,0);
 assert.equal(out.rawRowsPublished,0);
 assert.equal(JSON.stringify(out).includes("Burrow"),false);
});
test("fails closed for source-game conflicts and absent pinned prior positions",()=>{
 const conflicts=replay([offer(),offer({projectionId:"conflict",opponent:"LAR"})],at,items,positions);
 assert.equal(conflicts.games.conflicting,1);
 assert.equal(conflicts.counts.conflicting_event,2);
 const unlinked=replay([offer()],at,items,{...positions,nativeDigest:"different"});
 assert.equal(unlinked.counts.no_unique_identity_candidate,1);
});
