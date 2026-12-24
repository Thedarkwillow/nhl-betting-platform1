"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{replay,notYetOpen,scheduleCandidate,historicalRoster}=require("../scripts/nba-morning-archive-recovery.cjs");
const at="2026-12-05T17:06:00Z",start="2026-12-06T00:30:00Z",proof="a".repeat(64);
const doc={observedAt:at,event:{home_team:"Detroit Pistons",away_team:"Boston Celtics",commence_time:start}};
const item={game:{season:2026,id:123,postseason:false,postponed:false,status_state:"scheduled",datetime:start,home_team:{abbreviation:"DET",full_name:"Detroit Pistons"},visitor_team:{abbreviation:"BOS",full_name:"Boston Celtics"}},observedAt:"2026-12-04T17:00:00Z",proof};
test("conditional schedule requires exact pre-capture clock, team direction, status and unique BDL event",()=>{
 const e=scheduleCandidate(doc,[item]);a.equal(e.eventId,"balldontlie:nba:123");a.equal(e.teams[0].homeAway,"home");
 for(const change of [{datetime:"2026-12-06T00:31:00Z"},{status_state:"final"},{postponed:true},{home_team:item.game.visitor_team}])a.equal(scheduleCandidate(doc,[{...item,game:{...item.game,...change}}]),null);
 a.equal(scheduleCandidate(doc,[{...item,observedAt:start}]),null);
 a.equal(scheduleCandidate(doc,[item,{...item,game:{...item.game,id:124}}]),null);
});
test("historical identity is not a current roster, needs two same-team appearances, no future or conflicting IDs",()=>{
 const make=(id,startAt,team="DET",playerId=5)=>({kind:"nba_official_web_final_history_v1",source:"nba.com official game box score",officialFinalClockVerified:true,sourceResponseSha256:proof,gameId:id,startAt,capturedAt:new Date(Date.parse(startAt)+4*3600000).toISOString(),rows:[{gameId:id,appeared:true,identityVerified:true,officialGameFinalVerified:true,playerId,player:"Example Player",team}]});
 const x=make(22600001,"2026-12-01T00:00:00Z"),y=make(22600002,"2026-12-02T00:00:00Z"),e=scheduleCandidate(doc,[item]);
 a.equal(historicalRoster([x,y],e,at).length,1);a.equal(historicalRoster([x],e,at).length,0);
 a.equal(historicalRoster([x,y,make(22600003,"2026-12-03T00:00:00Z","DET",6)],e,at).length,0);
 a.equal(historicalRoster([x,y,make(22600004,"2026-12-04T00:00:00Z","LAL")],e,at).length,0);
 a.equal(historicalRoster([x,y,make(22600005,"2026-12-06T00:00:00Z","LAL")],e,at).length,1);
});
test("a slot that has not opened yet is not reported as a missing archive",async()=>{
 a.equal(notYetOpen("2026-12-24","09","2026-12-24T15:55:00Z"),true);a.equal(notYetOpen("2026-12-24","09","2026-12-24T17:00:00Z"),false);a.equal(notYetOpen("2026-12-23","09","2026-12-24T15:55:00Z"),false);
 const run=(date,now)=>replay({read:async()=>{throw Error("r2_read_denied");}},{date,clock:()=>now,getIdentity:async()=>({events:[]})});
 // The opened slot still has to be archived.
 const morning=await run("2026-12-24","2026-12-24T15:55:00Z");a.deepEqual(morning.slots.map(s=>s.status),["archive_or_context_unverified","slot_not_open_yet"]);a.equal(morning.status,"partial_or_missing_archive");
 const later=await run("2026-12-24","2026-12-24T19:00:00Z");a.deepEqual(later.slots.map(s=>s.status),["archive_or_context_unverified","archive_or_context_unverified"]);a.equal(later.status,"partial_or_missing_archive");
 a.equal((await run("2026-12-24","2026-12-24T09:00:00Z")).status,"no_slot_open_yet");
});
