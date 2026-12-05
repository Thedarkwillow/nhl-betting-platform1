"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{scheduleCandidate,historicalRoster}=require("../scripts/nba-morning-archive-recovery.cjs");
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
 const x=make(226000001,"2026-12-01T00:00:00Z"),y=make(226000002,"2026-12-02T00:00:00Z"),e=scheduleCandidate(doc,[item]);
 a.equal(historicalRoster([x,y],e,at).length,1);a.equal(historicalRoster([x],e,at).length,0);
 a.equal(historicalRoster([x,y,make(226000003,"2026-12-03T00:00:00Z","DET",6)],e,at).length,0);
 a.equal(historicalRoster([x,y,make(226000004,"2026-12-04T00:00:00Z","LAL")],e,at).length,0);
 a.equal(historicalRoster([x,y,make(226000005,"2026-12-06T00:00:00Z","LAL")],e,at).length,1);
});
