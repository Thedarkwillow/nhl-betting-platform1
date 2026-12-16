"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {snapshot,observations,buildBatch,toi,DIR}=require("../scripts/neon-nhl-player-game-intake.cjs");
const now=Date.parse("2026-12-15T12:00:00Z");
const sk=(playerId,team,o={})=>({playerId,team,stats:{goals:0,assists:0,points:0,sog:1,hits:0,blockedShots:0,...o},toi:"18:44",appeared:true,listedGamePosition:"C"});
const gk=(playerId,team,o={})=>({playerId,team,stats:{saves:25,goalsAgainst:2,...o},toi:"60:00",appeared:true});
function game(eventId,startAt="2026-12-01T01:30:00Z",observedAt="2026-12-10T00:00:00Z",home="UTA",away="EDM"){
 return {event:{sport:"nhl",namespace:"nhl:official",eventId,startAt,status:"post",completed:true,
  teams:[{id:home,abbr:home,name:"x",homeAway:"home"},{id:away,abbr:away,name:"y",homeAway:"away"}]},
  observedAt,sourceDigest:"c".repeat(64),
  rows:[sk("8470001",home,{goals:1,assists:1,points:2,sog:0}),sk("8470002",away),gk("8470003",home),gk("8470004",away)]};
}
const file=(games,observedAt="2026-12-10T00:00:00Z")=>{
 const bytes=Buffer.from(JSON.stringify({kind:"nhl_official_recent_final_stats_v1",observedAt,games,originalPlatformSettlementVerified:false}));
 return {name:createHash("sha256").update(bytes).digest("hex")+".json",bytes};
};
test("settled regular-season games only, sorted, exact IDs, archive digest, no names, goals may exceed shots",()=>{
 const f=file([game("2026020200"),game("2026020100"),game("2026020300","2026-12-09T01:00:00Z"),game("2026030001")]);
 const r=buildBatch(observations([f],now));
 assert.deepEqual([r.gamesInArchive,r.nonRegularSeason,r.unsettled,r.settledGames,r.eligible,r.skaterRows,r.goalieRows],[4,1,1,2,2,4,4]);
 assert.deepEqual(r.records.map(x=>x.game_id),["2026020100","2026020200"]);
 const g=r.records[0];
 assert.equal(g.archive_key,DIR+"/"+f.name);assert.equal(g.archive_sha256,f.name.slice(0,64));
 assert.deepEqual(g.teams,[{team:"EDM",isHome:false,skaterRows:1,goalieRows:1},{team:"UTA",isHome:true,skaterRows:1,goalieRows:1}]);
 assert.deepEqual([g.skaters[0].goals,g.skaters[0].shotsOnGoal,g.skaters[0].toiSeconds,g.skaters[0].opponent],[1,0,1124,"EDM"]);
 assert.equal(JSON.stringify(g).includes('"name"'),false);
 assert.deepEqual(r.rejected,{});assert.equal(r.paidRequests,0);
 assert.equal(buildBatch(observations([f],now),{season:2025}).gamesInArchive,0);
});
test("repeat observations: identical copies use the earliest settled one; disagreement is quarantined",()=>{
 const a=file([game("2026020100","2026-12-01T01:30:00Z","2026-12-09T00:00:00Z")],"2026-12-09T00:00:00Z");
 const b=file([game("2026020100","2026-12-01T01:30:00Z","2026-12-11T00:00:00Z")],"2026-12-11T00:00:00Z");
 const early=game("2026020100","2026-12-01T01:30:00Z","2026-12-01T05:00:00Z");early.rows[1].stats.hits=9;// unsettled copy ignored
 const c=file([early],"2026-12-01T05:00:00Z");
 const r=buildBatch(observations([b,c,a],now));
 assert.deepEqual([r.observations,r.eligible],[3,1]);assert.equal(r.records[0].archive_sha256,a.name.slice(0,64));
 const late=game("2026020100","2026-12-01T01:30:00Z","2026-12-12T00:00:00Z");late.rows[1].stats.hits=1;
 const d=file([late],"2026-12-12T00:00:00Z");
 assert.deepEqual(buildBatch(observations([a,b,d],now)).rejected,{conflicting_observations:1});
});
test("digest, kind and clock are enforced",()=>{
 const f=file([game("2026020100")]);
 assert.throws(()=>snapshot("0".repeat(64)+".json",f.bytes,now),/archive_digest/);
 const x=file([game("2026020100")],"2027-01-01T00:00:00Z");assert.throws(()=>snapshot(x.name,x.bytes,now),/source_clock/);
 assert.equal(toi("62:05"),3725);assert.throws(()=>toi("10:75"),/invalid_toi/);assert.throws(()=>toi(null),/invalid_toi/);
});
test("quarantine impossible rows by code",()=>{
 for(const [change,code] of [
  [g=>g.rows[0].stats.points=1,"invalid_stat"],[g=>g.rows[0].stats.hits=-1,"invalid_stat"],[g=>delete g.rows[0].stats.sog,"invalid_stat"],
  [g=>g.rows[0].team="NYR","row_team_mismatch"],[g=>g.rows[1].playerId="8470001","invalid_player"],[g=>g.rows[1].playerId="Connor","invalid_player"],
  [g=>g.rows.splice(3,1),"incomplete_game"],[g=>g.rows[0].toi="5","invalid_toi"],[g=>g.rows[0].listedGamePosition="G","invalid_position"],
  [g=>g.rows[2].listedGamePosition="C","invalid_position"],[g=>g.event.completed=false,"game_not_final"],[g=>g.sourceDigest="x","source_digest"],
  [g=>g.event.teams[1].abbr="UTA","invalid_teams"],[g=>g.rows[0].appeared=false,"not_appeared"]
 ]){const g=game("2026020100");change(g);const r=buildBatch(observations([file([g])],now));assert.equal(r.rejected[code],1,code);assert.equal(r.eligible,0);}
});
test("batch bounds",()=>{
 const by=observations([file([game("2026020100"),game("2026020200")])],now);
 assert.throws(()=>buildBatch(by,{limit:101}),/invalid_batch/);assert.throws(()=>buildBatch(by,{offset:-1}),/invalid_batch/);
 const r=buildBatch(by,{offset:1,limit:1});assert.deepEqual([r.scanned,r.nextOffset,r.records[0].game_id],[1,2,"2026020200"]);
});
