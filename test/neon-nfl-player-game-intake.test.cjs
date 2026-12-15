"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {snapshot,latest,buildBatch,STATS}=require("../scripts/neon-nfl-player-game-intake.cjs");
const now=Date.parse("2026-12-15T12:00:00Z");
const stats=(o={})=>({...Object.fromEntries(STATS.map(k=>[k,0])),...o});
const game=(id,o={})=>{const [s,w,a,h]=id.split("_");return {gameId:id,season:+s,week:+w,away:a==="LA"?"LAR":a,home:h,startAt:"2026-12-01T18:00:00Z",espnEventId:"401",completedScoreObserved:true,...o};};
const row=(g,playerId,team,opponent,o={})=>({gameId:g.gameId,gameStartAt:g.startAt,name:"fixture",playerId,team,opponent,week:g.week,stats:stats(o)});
function fixture(observedAt="2026-12-10T00:00:00Z"){
 const a=game("2026_13_LA_SF"),b=game("2026_13_BUF_KC"),c=game("2026_14_NE_NYJ",{startAt:"2026-12-08T00:00:00Z"}),d=game("2026_14_DAL_PHI",{completedScoreObserved:false});
 return {kind:"nflverse_public_native_history_v1",season:2026,observedAt,completeHistoricalSeason:false,
  attribution:{source:"nflverse contributors, nflverse-data via nflreadpy",license:"CC BY 4.0 (nflverse general license)"},
  games:[a,b,c,d],rosters:[],
  playerRows:[row(a,"00-0000001","LAR","SF",{completions:20,attempts:30,passing_yards:250,rushing_yards:-3}),row(a,"00-0000002","SF","LAR"),
   row(b,"00-0000003","BUF","KC"),row(b,"00-0000004","KC","BUF"),row(c,"00-0000005","NE","NYJ"),row(c,"00-0000006","NYJ","NE")]};
}
const file=d=>{const bytes=Buffer.from(JSON.stringify(d)+"\n");return {name:createHash("sha256").update(bytes).digest("hex")+".json",bytes};};
test("settled games only, sorted, with exact IDs, archive digest, normalized team codes and no names",()=>{
 const f=file(fixture()),r=buildBatch(snapshot(f.name,f.bytes,now));
 assert.deepEqual([r.gamesInArchive,r.settledGames,r.unsettledOrIncomplete,r.eligible,r.playerRows],[4,2,2,2,4]);
 assert.deepEqual(r.records.map(x=>x.game_id),["2026_13_BUF_KC","2026_13_LA_SF"]);
 const g=r.records[1];
 assert.equal(g.archive_key,"research/pickfinder-public-nfl-v1/season/"+f.name);assert.equal(g.archive_sha256,f.name.slice(0,64));
 assert.deepEqual(g.teams,[{team:"LAR",isHome:false,playerRows:1},{team:"SF",isHome:true,playerRows:1}]);
 assert.equal(g.players[0].rushing_yards,-3);assert.equal(g.players[0].name,undefined);
 assert.deepEqual(r.rejected,{});assert.equal(r.paidRequests,0);
});
test("latest snapshot per season wins; digest and attribution are enforced",()=>{
 const a=file(fixture("2026-12-10T00:00:00Z")),b=file(fixture("2026-12-12T00:00:00Z"));
 assert.equal(latest([b,a],2026,now).doc.observedAt,"2026-12-12T00:00:00Z");
 assert.equal(buildBatch(latest([a,b],2026,now)).settledGames,3);
 assert.throws(()=>latest([a],2025,now),/season_missing/);
 assert.throws(()=>snapshot("0".repeat(64)+".json",a.bytes,now),/archive_digest/);
 const d=fixture();d.attribution.license="proprietary";const x=file(d);assert.throws(()=>snapshot(x.name,x.bytes,now),/attribution/);
 const e=fixture("2027-01-01T00:00:00Z"),y=file(e);assert.throws(()=>snapshot(y.name,y.bytes,now),/source_clock/);
});
test("quarantine impossible rows by code without failing silently",()=>{
 for(const [change,code] of [
  [d=>d.playerRows[0].stats.completions=31,"invalid_stat"],[d=>d.playerRows[0].stats.carries=-1,"invalid_stat"],
  [d=>delete d.playerRows[0].stats.targets,"invalid_stat"],[d=>d.playerRows[0].team="NYJ","row_team_mismatch"],
  [d=>d.playerRows[1].playerId="00-0000001","invalid_player"],[d=>d.playerRows[1].playerId="Aaron","invalid_player"],
  [d=>d.playerRows.splice(3,1),"incomplete_game"],[d=>d.playerRows[0].week=12,"row_game_mismatch"],
  [d=>d.games[0].espnEventId="x","invalid_espn_id"],[d=>d.games[0].week=12,"game_week"]
 ]){const d=fixture();change(d);const f=file(d),r=buildBatch(snapshot(f.name,f.bytes,now));assert.equal(r.rejected[code],1,code);}
 const d=fixture();d.playerRows.push({...d.playerRows[0],gameId:"2026_15_X_Y"});const f=file(d);
 assert.equal(buildBatch(snapshot(f.name,f.bytes,now)).rejected.orphan_player_rows,1);
});
test("batch bounds",()=>{
 const f=file(fixture()),s=snapshot(f.name,f.bytes,now);
 assert.throws(()=>buildBatch(s,{limit:101}),/invalid_batch/);assert.throws(()=>buildBatch(s,{offset:-1}),/invalid_batch/);
 const r=buildBatch(s,{offset:1,limit:1});assert.deepEqual([r.scanned,r.nextOffset,r.records[0].game_id],[1,2,"2026_13_LA_SF"]);
});
