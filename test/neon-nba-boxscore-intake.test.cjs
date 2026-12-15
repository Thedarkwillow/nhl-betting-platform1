"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {validate,readBatch}=require("../scripts/neon-nba-boxscore-intake.cjs");
const {key}=require("../scripts/collect-nba-official-boxscores.cjs");
const now=Date.parse("2026-12-15T01:00:00Z");
const player=(personId,o={})=>({personId,played:true,starter:false,position:null,minutes:1500.5,fga:10,fgm:4,fta:2,ftm:2,tov:1,tpa:3,pts:11,reb:5,ast:2,...o});
function fixture(id="0022600001"){
 return {kind:"nba_official_boxscore_v1",gameId:id,observedAt:"2026-12-14T09:41:00Z",source:"cdn.nba.com liveData boxscore",sourceDigest:"a".repeat(64),
  semantics:"fixture",gameDateUTC:"2026-12-14T00:30:00Z",
  teams:[{teamId:10,team:{fga:20,fta:4,tov:2,pts:22},players:[player(1,{starter:true,position:"SG"}),player(2,{played:false,minutes:null,fga:null,fgm:null})],reconciliation:{fga:true,fta:true,pts:true,tov:true}},
   {teamId:20,team:{fga:20,fta:4,tov:null,pts:22},players:[player(3),player(4)],reconciliation:{fga:true,fta:true,pts:true,tov:null}}]};
}
const bytes=d=>Buffer.from(JSON.stringify(d)+"\n");
test("normalized rows keep exact IDs, away/home order, provenance and archived nulls",()=>{
 const b=bytes(fixture()),r=validate("0022600001",b,now);
 assert.equal(r.archive_key,"morning/nba-official-boxscore/v1/0022600001.json");
 assert.equal(r.archive_sha256,createHash("sha256").update(b).digest("hex"));
 assert.deepEqual([r.away_team_id,r.home_team_id,r.player_rows],[10,20,4]);
 assert.deepEqual(r.teams.map(t=>t.isHome),[false,true]);
 assert.equal(r.teams[1].reconciledTov,null);
 assert.equal(r.players[0].position,"SG");assert.equal(r.players[1].secondsPlayed,null);assert.equal(r.players[1].fga,null);
 assert.equal(r.players[0].tpm,undefined);assert.equal(r.players[0].name,undefined);
});
test("reject wrong game, clocks, teams, duplicate players and impossible stats",()=>{
 for(const change of [
  d=>d.gameId="0022600002",d=>d.kind="other",d=>d.source="other",d=>d.sourceDigest="x",d=>d.observedAt="2027-01-01T00:00:00Z",
  d=>d.gameDateUTC=d.observedAt,d=>d.teams.pop(),d=>d.teams[1].teamId=10,d=>d.teams[1].players[0].personId=1,
  d=>d.teams[0].players[0].fgm=11,d=>d.teams[0].players[0].pts=-1,d=>d.teams[0].players[0].minutes=-1,
  d=>d.teams[0].players[0].played="1",d=>d.teams[0].reconciliation.fga=null,d=>d.teams[0].players[0].position="sg<",
  d=>d.teams[0].players=[]
 ]){const d=fixture();change(d);assert.throws(()=>validate("0022600001",bytes(d),now));}
});
test("bounded scan counts missing games and quarantines invalid ones without reading outside the season scope",async()=>{
 const m=new Map([[key("0022600001"),bytes(fixture())],[key("0022600003"),bytes({...fixture("0022600003"),teams:[]})]]),seen=[];
 const r=await readBatch({read:async k=>{seen.push(k);return m.get(k)??null;}},{season:2026,start:1,limit:4,now});
 assert.deepEqual([r.scanned,r.missing,r.eligible,r.playerRows,r.nextNumber],[4,2,1,4,5]);
 assert.equal(r.rejected.team_count,1);assert.equal(r.paidRequests,0);
 assert.ok(seen.every(k=>/^morning\/nba-official-boxscore\/v1\/00226\d{5}\.json$/.test(k)));
 await assert.rejects(readBatch({read:async()=>null},{limit:101}));
 const end=await readBatch({read:async()=>null},{start:1229,limit:100,now});assert.equal(end.scanned,2);
});
