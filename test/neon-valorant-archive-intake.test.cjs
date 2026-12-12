"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {validate,readBatch}=require("../scripts/neon-valorant-archive-intake.cjs");
const {BASE}=require("../scripts/collect-vlr-valorant.cjs");
const now=Date.parse("2026-12-12T01:00:00Z");
function fixture(){
 const d={kind:"vlr_valorant_match_games_v1",source:"https://www.vlr.gg",sourceUrl:"https://www.vlr.gg/123/",
  observedAt:"2026-12-11T23:00:00Z",responseSha256:"a".repeat(64),matchClock:"utc_from_eastern",
  match:{matchId:123,datetime:"2026-12-11T20:00:00Z",eventId:6,team1Id:10,team2Id:20,final:true,completed:true},
  games:[{matchId:123,gameNum:1,vlrGameId:99,map:"fixture",team1Id:10,team2Id:20,team1Score:13,team2Score:9,playerStatsStatus:"populated"}],
  players:Array.from({length:10},(_,i)=>({matchId:123,gameNum:1,teamId:i<5?10:20,playerId:100+i,playerTag:"fixture"+i,identity:"provider_player_id",kills:10+i,deaths:10,assists:5}))};
 return d;
}
function pack(d,i=1){
 const bytes=Buffer.from(JSON.stringify(d)),sha=createHash("sha256").update(bytes).digest("hex"),key=BASE+"/matches/2026-12-11/123-"+sha.slice(0,16)+".json";
 return {ik:BASE+"/index/"+i+".json",ix:Buffer.from(JSON.stringify({matchId:123,key})),bytes,key};
}
function run(d){const p=pack(d);return validate(p.ik,p.ix,p.bytes,now);}
test("restricted normalized rows retain provenance and never invent completion or forecast fields",()=>{
 const row=run(fixture());assert.equal(row.map_count,1);assert.equal(row.player_map_count,10);assert.equal(row.document.maps[0].archiveGameNum,1);
 assert.equal(row.document.players[0].kills,10);assert.equal(row.completed_at,undefined);assert.equal(row.document.predictions,undefined);
});
test("legacy Eastern wall clock normalized using collector",()=>{
 const d=fixture();delete d.matchClock;d.match.datetime="2026-12-11T15:00:00Z";
 assert.equal(run(d).scheduled_at,"2026-12-11T20:00:00Z");
});
test("reject missing or invalid match, map, identities and clock",()=>{
 for(const change of [
  d=>d.match.final=false,d=>d.match.datetime=d.observedAt,d=>d.matchClock="unknown",d=>d.players.pop(),
  d=>d.players[0].teamId=20,d=>d.players[0].playerId=d.players[1].playerId,d=>d.players[0].kills=-1,
  d=>d.games[0].vlrGameId=null,d=>d.games[0].team2Score=13,d=>d.players.forEach(p=>{p.kills=0;p.deaths=0;})
 ]){const d=fixture();change(d);assert.throws(()=>run(d));}
 const p=pack(fixture());assert.throws(()=>validate(p.ik,p.ix,Buffer.from("{}"),now),/digest/);
});
test("bounded archive scan quarantines divergent copies and suppresses identical ones",async()=>{
 const a=pack(fixture()),d=fixture();d.players[0].kills++;const b=pack(d,3);
 const map=new Map([[a.ik,a.ix],[BASE+"/index/2.json",a.ix],[b.ik,b.ix],[a.key,a.bytes],[b.key,b.bytes]]);
 const read=async k=>map.get(k)??null;
 const batch=await readBatch({read},{start:1,limit:3,now});
 assert.equal(batch.eligible,0);assert.equal(batch.duplicates,1);assert.equal(batch.rejected.conflicting_match_archive,1);assert.equal(batch.nextIndex,4);
 const one=await readBatch({read},{start:1,limit:2,now});assert.equal(one.eligible,1);assert.equal(one.duplicates,1);
});

test("skip nonfinal records but retain valid completed records",async()=>{const d=fixture();d.match.final=false;d.match.completed=false;const a=pack(d),b=pack(fixture(),2);const map=new Map([[a.ik,a.ix],[b.ik,b.ix],[a.key,a.bytes],[b.key,b.bytes]]);const batch=await readBatch({read:async k=>map.get(k)??null},{start:1,limit:2,now});assert.equal(batch.eligible,1);assert.deepEqual(batch.skipped,{not_final:1});assert.deepEqual(batch.rejected,{});d.match.team1Id=null;assert.throws(()=>run(d),/invalid_teams/);});
