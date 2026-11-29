"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {KIND,confirm}=require("../src/official-lineup-confirmation.cjs");
const startAt="2026-11-29T22:00:00Z",asOf="2026-11-29T21:00:00Z";
const nl={sport:"NHL",eventId:"2026020429",playerId:"8480022",team:"BOS",opponent:"VAN",startAt};
const nh={...nl,kind:KIND,role:"starting_goalie",status:"confirmed",sourceSha256:"a".repeat(64),
 observedAt:"2026-11-29T19:00:00Z",retainedAt:"2026-11-29T19:05:00Z",
 sourceUrl:"https://www.nhl.com/bruins/news/report",immutableReadbackVerified:true,
 explicitOfficialEventClaimVerified:true};
test("Positive evidence is separate from projection, injury, wrong event/time, and stale retention",()=>{
 assert.equal(confirm(nl,[nh],asOf).confirmed,true);
 for(const change of [{status:"projected"},{status:"available"},{immutableReadbackVerified:false},
  {eventId:"2026020430"},{opponent:"EDM"},{sourceUrl:"https://evilnhl.com/test"},
  {explicitOfficialEventClaimVerified:false},{retainedAt:startAt},
  {observedAt:"2026-11-29T15:00:00Z"}])assert.equal(confirm(nl,[{...nh,...change}],asOf).confirmed,false);
 assert.equal(confirm(nl,[nh],startAt).confirmed,false);
 const {assess}=require("../src/nhl-pregame-availability-v2.cjs");
 const n=assess({gameId:2026020429,playerId:8480022,team:"BOS",opponent:"VAN",gameStartAt:startAt},{now:asOf,confirmations:[nh]});
 assert.equal(n.activeParticipationVerified,true);
 assert.equal(n.bettingEligible,false);
});
test("A late competing goalie confirmation abstains until the prior claim is withdrawn",()=>{
 const next={...nh,playerId:"8480023",observedAt:"2026-11-29T20:00:00Z",retainedAt:"2026-11-29T20:05:00Z"};
 assert.equal(confirm(nl,[nh,next],asOf).confirmed,false);
 assert.equal(confirm({...nl,playerId:next.playerId},[nh,next,{...next,playerId:nh.playerId,status:"withdrawn"}],asOf).confirmed,true);
});
test("NBA and NFL roles are distinct and injury availability does not prove either",()=>{
 for(const [sport,role,eventId,playerId,site,team,opponent] of [
  ["NBA","starter","0022600320","1629029","nba","BOS","MIL"],
  ["NFL","game_day_active","2026_12_KC_LV","00-0033873","nfl","KC","LV"]
 ]){
  const p={sport,eventId,playerId,team,opponent,startAt},r={...nh,...p,role,sourceUrl:`https://www.${site}.com/news/source`};
  assert.equal(confirm(p,[r],asOf).confirmed,true);
  if(sport==="NBA"){
   const injury={kind:"nba_pregame_availability_v1",observedAt:asOf,
    rows:[{team,playerId,status:"questionable",identityVerified:true}]};
   const {eventAvailability}=require("../src/nba-context-calibration-v2.cjs");
   const result=eventAvailability(p,injury,[r],asOf);
   assert.deepEqual(result.injury.uncertain,[playerId]);
   assert.equal(result.starter.confirmed,true);
   assert.equal(result.rotationWorkloadConfirmed,false);
  }
  assert.equal(confirm(p,[{...r,role:"starting_goalie"}],asOf).confirmed,false);
  assert.equal(confirm(p,[{...r,kind:"official_injury_report",status:"available"}],asOf).confirmed,false);
 }
});
