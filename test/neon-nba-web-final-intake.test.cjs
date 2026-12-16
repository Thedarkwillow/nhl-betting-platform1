"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {snapshot,observations,buildBatch,seconds,DIR}=require("../scripts/neon-nba-web-final-intake.cjs");
const now=Date.parse("2026-12-15T12:00:00Z");
const row=(gameId,playerId,team,opponent,home,wl,o={})=>({gameId,playerId,team,opponent,home,wl,player:"Name Withheld",
 appeared:true,identityVerified:true,officialGameFinalVerified:true,minutes:34.78333333333333,points:5,rebounds:5,assists:3,
 threePointersMade:1,steals:2,blocks:0,turnovers:1,fieldGoalsMade:2,fieldGoalsAttempted:6,twoPointersMade:1,
 twoPointersAttempted:3,threePointersAttempted:3,freeThrowsMade:0,freeThrowsAttempted:0,prizePicksFantasyScore:20.5,
 pointsReboundsAssists:13,gameDate:"2026-11-27",...o});
function doc(gameId,startAt="2026-11-28T02:30Z",capturedAt="2026-12-10T00:00:00.000Z"){
 return {kind:"nba_official_web_final_history_v1",source:"nba.com official game box score",sourceResponseSha256:"a".repeat(64),
  capturedAt,gameId,startAt,historicalAppearancesOnly:true,officialFinalClockVerified:true,seasonCompletenessVerified:false,
  originalPlatformSettlementVerified:false,sourceUrl:"https://www.nba.com/game/x/box-score",
  scheduleEvidence:{source:"x",routeResponseSha256:"b".repeat(64),independentResponseSha256:"c".repeat(64)},
  rows:[row(gameId,1630170,"SAS","LAL",true,"W",{points:7,twoPointersMade:2,fieldGoalsMade:3}),row(gameId,1630171,"SAS","LAL",true,"W"),
   row(gameId,2544,"LAL","SAS",false,"L")]};
}
const file=d=>{const bytes=Buffer.from(JSON.stringify(d));return {name:createHash("sha256").update(bytes).digest("hex")+".json",bytes};};
test("settled regular-season games only, sorted, exact IDs, archive digest, no names or derived scores",()=>{
 const f=[file(doc(22600200)),file(doc(22600100)),file(doc(22600300,"2026-12-09T01:00Z")),file(doc(42500207)),file(doc(12600018))];
 const r=buildBatch(observations(f,now));
 assert.deepEqual([r.gamesInArchive,r.nonRegularSeason,r.unsettled,r.settledGames,r.eligible,r.playerRows],[5,2,1,2,2,6]);
 assert.deepEqual(r.records.map(x=>x.game_id),["0022600100","0022600200"]);
 const g=r.records[0];
 assert.equal(g.archive_key,DIR+"/"+f[1].name);assert.equal(g.archive_sha256,f[1].name.slice(0,64));
 assert.equal(g.season,2026);assert.equal(g.start_at,"2026-11-28T02:30:00.000Z");
 assert.deepEqual(g.teams,[{team:"LAL",isHome:false,won:false,points:5,playerRows:1},{team:"SAS",isHome:true,won:true,points:12,playerRows:2}]);
 assert.deepEqual([g.players[0].secondsPlayed,g.players[0].threesMade,g.players[0].threePa],[2087,1,3]);
 const s=JSON.stringify(g);assert.equal(s.includes("Name Withheld")||s.includes("prizePicks")||s.includes("pointsRebounds"),false);
 assert.deepEqual(r.rejected,{});assert.equal(r.paidRequests,0);
 assert.equal(buildBatch(observations(f,now),{season:2025}).gamesInArchive,1);
});
test("rows without shooting splits are kept with null splits; partial splits are quarantined",()=>{
 const d=doc(22600100);for(const k of ["fieldGoalsMade","fieldGoalsAttempted","twoPointersMade","twoPointersAttempted","threePointersAttempted","freeThrowsMade","freeThrowsAttempted"])delete d.rows[2][k];
 const r=buildBatch(observations([file(d)],now));assert.equal(r.eligible,1);assert.equal(r.records[0].players[2].fga,null);
 const p=doc(22600100);delete p.rows[2].freeThrowsMade;
 assert.deepEqual(buildBatch(observations([file(p)],now)).rejected,{invalid_stat:1});
});
test("repeat observations: identical copies use the earliest settled one; disagreement is quarantined",()=>{
 const a=file(doc(22600100,"2026-11-28T02:30Z","2026-12-09T00:00:00Z")),b=file(doc(22600100,"2026-11-28T02:30Z","2026-12-11T00:00:00Z"));
 const early=doc(22600100,"2026-11-28T02:30Z","2026-11-28T05:00:00Z");early.rows[1].rebounds=9;// unsettled copy ignored
 const r=buildBatch(observations([b,file(early),a],now));
 assert.deepEqual([r.observations,r.eligible],[3,1]);assert.equal(r.records[0].archive_sha256,a.name.slice(0,64));
 const late=doc(22600100,"2026-11-28T02:30Z","2026-12-12T00:00:00Z");late.rows[1].rebounds=6;
 assert.deepEqual(buildBatch(observations([a,b,file(late)],now)).rejected,{conflicting_observations:1});
});
test("digest, kind and clock are enforced",()=>{
 const f=file(doc(22600100));
 assert.throws(()=>snapshot("0".repeat(64)+".json",f.bytes,now),/archive_digest/);
 const x=file(doc(22600100,"2026-11-28T02:30Z","2027-01-01T00:00:00Z"));assert.throws(()=>snapshot(x.name,x.bytes,now),/source_clock/);
 const k=doc(22600100);k.kind="other";const y=file(k);assert.throws(()=>snapshot(y.name,y.bytes,now),/source_identity/);
 assert.equal(seconds(33),1980);assert.throws(()=>seconds(-1),/invalid_minutes/);assert.throws(()=>seconds(33.3337),/invalid_minutes/);
});
test("quarantine impossible rows by code",()=>{
 for(const [change,code] of [
  [d=>d.rows[0].points=8,"invalid_stat"],[d=>d.rows[0].rebounds=-1,"invalid_stat"],[d=>d.rows[0].threePointersAttempted=0,"invalid_stat"],
  [d=>d.rows[0].opponent="NYK","invalid_teams"],[d=>d.rows[1].playerId=1630170,"invalid_player"],[d=>d.rows[1].playerId="Wemby","invalid_player"],
  [d=>d.rows.splice(2,1),"invalid_teams"],[d=>d.rows[0].minutes="34:47","invalid_minutes"],[d=>d.rows[2].wl="W","invalid_teams"],
  [d=>d.rows[0].home=false,"invalid_teams"],[d=>d.officialFinalClockVerified=false,"game_not_final"],[d=>d.sourceResponseSha256="x","source_digest"],
  [d=>delete d.scheduleEvidence,"schedule_evidence"],[d=>d.rows[0].appeared=false,"not_verified"],[d=>d.rows[0].identityVerified=false,"not_verified"],
  [d=>d.rows[0].gameId=22600101,"row_game_mismatch"],[d=>{for(const r of d.rows)r.wl=r.wl==="W"?"L":"W";},"team_score_mismatch"]
 ]){const d=doc(22600100);change(d);const r=buildBatch(observations([file(d)],now));assert.equal(r.rejected[code],1,code);assert.equal(r.eligible,0);}
});
test("batch bounds",()=>{
 const by=observations([file(doc(22600100)),file(doc(22600200))],now);
 assert.throws(()=>buildBatch(by,{limit:101}),/invalid_batch/);assert.throws(()=>buildBatch(by,{offset:-1}),/invalid_batch/);
 const r=buildBatch(by,{offset:1,limit:1});assert.deepEqual([r.scanned,r.nextOffset,r.records[0].game_id],[1,2,"0022600200"]);
});
