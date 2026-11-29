"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {classify,audit}=require("../src/operator-prop-research-scope.cjs");
const {archiveOffers}=require("../scripts/audit-operator-prop-research-scopes.cjs");
const make=(sport,market,period,other={})=>({sport,market,period,platform:"PrizePicks",...other});
test("maps both operators without translating full game to a different period",()=>{
 assert.deepEqual(classify(make("NBA","2-PT Made","1Q")),{status:"mapped_scope",market:"twoPointersMade",segment:"quarter_1"});
 assert.deepEqual(classify(make("NHL","Shots on Goal","2nd period",{platform:"Underdog"})),
  {status:"mapped_scope",market:"shotsOnGoal",segment:"period_2"});
 assert.equal(classify(make("NFL","Rec Targets","full_game")).market,"receiving_targets");
 assert.equal(classify(make("NFL","1Q Receiving Yards","full_game")).status,"conflicting_or_unknown_period_label");
 assert.equal(classify(make("NHL","Shots on Goal (Combo)","full_game")).status,"exact_components_required");
 assert.equal(classify(make("NBA","Points","full_game",{participantCount:2})).status,"exact_components_required");
});
test("handles every esports title without treating a series or unknown mode as a specific map",()=>{
 for(const title of ["CS2","VALORANT","LOL","DOTA2","COD"]){
  const offer=make(title,"Kills","Maps 1-2",{maps:[1,2],edition:"demo",mode:"control"});
  assert.equal(classify(offer).segment,"1+2");
  assert.equal(classify({...offer,maps:[1]}).status,"unmapped_period");
 }
 assert.equal(classify(make("LOL","Headshots","Maps 1",{maps:[1]})).status,"unmapped_market");
 assert.equal(classify(make("COD","Kills","Maps 1",{maps:[1]})).status,"unmapped_period");
});
test("scope report counts every observation, preserves unrecognized and publishes no contents",()=>{
 const rows=archiveOffers({kind:"public_morning_restricted_board_v1",platform:"Underdog",league:"NBA",
 rows:[{id:"private-offer",line:7,market:{stat:"2-PT Made",period:"full game"},selections:[{side:"higher",available:true},{side:"lower",available:false}]},
 {id:"another-private-offer",market:{stat:"Unknown proprietary field",period:"Full Game"}}]});
 const r=audit(rows);
 assert.equal(r.offerCount,2);
 assert.deepEqual(r.groups[0].statuses,{mapped_scope:1,unmapped_market:1});
 assert.equal(r.groups[0].offeredSides,1);
 assert.equal(r.nativeStatsMatched,false);
 assert.doesNotMatch(JSON.stringify(r),/private-offer|proprietary/);
});
