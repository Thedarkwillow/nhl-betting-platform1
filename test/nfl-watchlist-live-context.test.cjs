"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {assess}=require("../src/nfl-watchlist-live-context.cjs");
const {audit}=require("../scripts/audit-nfl-watchlist-context-coverage.cjs");
const now="2026-12-20T17:00:00Z",eventStartsAt="2026-12-20T18:00:00Z",gameId="2026_15_HOU_JAX";
const id=n=>"00-"+String(n).padStart(7,"0");
const p={sport:"NFL",season:2026,week:15,gameId,team:"JAX",opponent:"HOU",historicalPlayerId:id(1),eventStartsAt};
const lineup={gameId,team:"JAX",opponent:"HOU",eventStartsAt,observedAt:"2026-12-20T16:40:00Z",firstGitAt:"2026-12-20T16:41:00Z",firstGitVerified:true,
 sourceUrl:"https://jaguars.com/news/starting-lineup",explicitStartingLineup:true,entries:[{position:"QB",gsisId:id(2)},...["LT","LG","C","RG","RT"].map((position,i)=>({position,gsisId:id(i+3)}))]};
function roster(){
 return {kind:"nfl_exact_official_game_day_active_roster_v1",gameId,fullGameRosterAuthenticated:true,firstGitSourceVerified:true,capturedAt:"2026-12-20T16:30:00Z",firstGitCommittedAt:"2026-12-20T16:31:00Z",
 entries:["JAX","HOU"].flatMap((team,j)=>Array.from({length:47},(_,i)=>({gameId,team,gsisId:id(1+i+j*100),status:"active",sourcePlayerAndGSISExact:true,signedOrAuthenticatedOfficialPublication:true,sourceUrl:"https://www.nfl.com/game-day-roster"})))};
}
const injury={kind:"nfl_first_party_published_game_status_v1",capturedAt:"2026-12-20T16:30:00Z",rows:[]};
test("receiver can inherit exact current team QB and positive player participation without assuming medical clearance",()=>{
 const a=assess(p,{now,roster:roster(),injury,starters:[lineup]});
 assert.equal(a.startingQBVerified,true);assert.equal(a.startingQBId,id(2));assert.equal(a.positiveParticipationVerified,true);
 assert.equal(a.playerInjuryStatus,"unknown");assert.equal(a.medicalClearanceVerified,false);
 assert.equal(a.fullModelContextVerified,false);assert.equal(a.status,"hold");assert.ok(a.reasons.includes("verified_outdoor_weather_missing_or_venue_not_resolved"));
});
test("QB change uses latest explicit starter, not previously verified starter",()=>{
 const replacement={...lineup,observedAt:"2026-12-20T16:50:00Z",firstGitAt:"2026-12-20T16:51:00Z",
 entries:[{position:"QB",gsisId:id(8)},...lineup.entries.slice(1)]};
 const a=assess(p,{now,roster:roster(),injury,starters:[lineup,replacement]});
 assert.equal(a.startingQBId,id(8));assert.equal(a.startingQBVerified,true);
});
test("ambiguous or unverified latest lineup fails closed instead of relying on old QB",()=>{
 for(const x of [{...lineup,entries:[]},{...lineup,observedAt:"2026-12-20T16:50:00Z",firstGitAt:"2026-12-20T16:51:00Z",firstGitVerified:false}]){
  const a=assess(p,{now,roster:roster(),injury,starters:[lineup,x]});assert.equal(a.startingQBVerified,false);assert.equal(a.status,"hold");
 }
});
test("wrong event, stale lineup and no active roster do not verify a starter",()=>{
 for(const x of [{...lineup,gameId:"2026_14_HOU_JAX"},{...lineup,observedAt:"2026-12-20T08:00:00Z",firstGitAt:"2026-12-20T08:01:00Z"},{...lineup,opponent:"TEN"}]){
  assert.equal(assess(p,{now,roster:roster(),injury,starters:[x]}).startingQBVerified,false);
 }
 const a=assess(p,{now,injury,starters:[lineup]});assert.equal(a.startingQBVerified,false);assert.equal(a.positiveParticipationVerified,false);
});
test("direct player or QB out report holds even with purported active roster",()=>{
 for(const injured of [id(1),id(2)]){
  const a=assess(p,{now,roster:roster(),starters:[lineup],injury:{...injury,rows:[{gsisId:injured,team:"JAX",season:2026,week:15,modifiedAt:injury.capturedAt,status:"out"}]}});
  assert.equal(a.status,"hold");
  if(injured===id(1))assert.equal(a.positiveParticipationVerified,false);else assert.equal(a.startingQBVerified,false);
 }
});
test("pregame cutoff and invalid event are fail closed",()=>{
 assert.equal(assess(p,{now:"2026-12-20T17:50:00Z",starters:[lineup]}).status,"hold");
 assert.equal(assess({...p,opponent:"TEN"},{now,starters:[lineup]}).status,"hold");
});
const shortlist={kind:"prop_nexus_shortlist_v1",platform:"PrizePicks",generatedAt:now,boardBlob:"a".repeat(40),researchOnly:true,calibrated:false,modelApproved:false,positiveParticipationVerified:false,liveAvailabilityVerified:false,truncated:false,shortlisted:1,
 rows:[{sport:"NFL",gameStartAt:eventStartsAt,observedAt:"2026-12-20T16:40:00Z",tier:"standard",availability:"unknown",last10:[10,10],h2h:[3,4],player:"PRIVATE NAME"}]};
test("public audit counts missing context without revealing names or confusing score with verification",()=>{
 const a=audit(shortlist);assert.equal(a.byTier.standard.unknownPlayerAvailability,1);assert.equal(a.byTier.standard.headToHeadBelowFive,1);assert.equal(a.byTier.standard.fullContextNotVerified,1);assert.ok(!JSON.stringify(a).includes("PRIVATE NAME"));
 assert.throws(()=>audit({...shortlist,positiveParticipationVerified:true}),/invalid_shortlist/);
});
test("audit rejects future observations and impossible hit counts",()=>{
 assert.throws(()=>audit({...shortlist,rows:[{...shortlist.rows[0],observedAt:eventStartsAt}]}),/invalid_nfl_row/);
 assert.throws(()=>audit({...shortlist,rows:[{...shortlist.rows[0],last10:[11,10]}]}),/invalid_nfl_row/);
});
test("all available live lineup inputs verified still cannot certify full model context",()=>{
 const quote={gameId,team:"JAX",opponent:"HOU",eventStartsAt,observedAt:"2026-12-20T16:45:00Z",firstGitAt:"2026-12-20T16:46:00Z",firstGitVerified:true,source:"The Odds API",teamSpread:3,total:42,twoSidedVerified:true,marketUpdatedAt:"2026-12-20T16:44:00Z"};
 const wx={gameId,team:"JAX",opponent:"HOU",eventStartsAt,observedAt:"2026-12-20T15:45:00Z",firstGitAt:"2026-12-20T15:46:00Z",firstGitVerified:true,source:"NOAA/NWS hourly forecast",venueVerified:true,isForecast:true,roofExposure:"outdoor",windSpeedKmh:12,precipitationProbabilityPct:20,issuedAt:"2026-12-20T15:30:00Z"};
 const a=assess(p,{now,roster:roster(),injury,starters:[lineup],quotes:[{...quote,book:"A"},{...quote,book:"B"}],weather:[wx]});
 assert.equal(a.status,"live_lineup_inputs_verified");assert.equal(a.fullModelContextVerified,false);assert.equal(a.modelPromoted,false);
});
