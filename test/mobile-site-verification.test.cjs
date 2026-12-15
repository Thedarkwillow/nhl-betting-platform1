"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {VIEWPORTS}=require("../scripts/mobile-site-verification.cjs");
test("representative Android viewports are covered",()=>{
 a.ok(VIEWPORTS.some(v=>v.width<=360));a.ok(VIEWPORTS.some(v=>v.width>=412));a.ok(VIEWPORTS.every(v=>v.height>=640));
});
const {problemsFor,emptyBoardAccepted}=require("../scripts/mobile-site-verification.cjs");
const base={viewport:"v",horizontalOverflowPx:0,navAnchorExists:true,gradePanelLoaded:true,tierFilterPresent:true,smallTapTargetGroups:{},playerProfilesPresent:true};
test("empty profile list passes only when the deployed board has zero rows and says so",()=>{
 a.deepEqual(problemsFor([{...base,playerProfilesListed:0,publishedBoardRows:0,playerProfilesEmptyStateShown:true}]),[]);
});
test("empty profile list still fails when the board has rows, is unreadable or shows no empty state",()=>{
 for(const extra of [{publishedBoardRows:12,playerProfilesEmptyStateShown:true},{publishedBoardRows:null,playerProfilesEmptyStateShown:true},{publishedBoardRows:0,playerProfilesEmptyStateShown:false},{}]){
  const r={...base,playerProfilesListed:0,...extra};a.equal(emptyBoardAccepted(r),false);
  a.deepEqual(problemsFor([r]),["v: player profiles list empty"]);
 }
});
test("listed profiles keep the open, expand and labelling checks",()=>{
 const p=problemsFor([{...base,playerProfilesListed:5,playerProfileProps:0}]);
 a.ok(p.includes("v: player profile did not open"));a.ok(p.includes("v: profile history not labelled as past results"));
});
const {shouldRetry,isSiteUrl}=require("../scripts/mobile-site-verification.cjs");
test("one retry only after a GitHub Pages server error that coincides with a problem",()=>{
 const bad={...base,playerProfilesListed:0,publishedBoardRows:0,playerProfilesEmptyStateShown:false};
 a.equal(shouldRetry({...bad,siteServerErrors:1}),true);
 a.equal(shouldRetry({...bad,siteServerErrors:0}),false);
 a.equal(shouldRetry({...base,playerProfilesListed:0,publishedBoardRows:0,playerProfilesEmptyStateShown:true,siteServerErrors:2}),false);
 a.equal(isSiteUrl("https://thedarkwillow.github.io/nhl-betting-platform1/assets/player-profiles.js"),true);
 a.equal(isSiteUrl("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard"),false);
 a.deepEqual(problemsFor([{...bad,siteServerErrors:1}]),["v: player profiles list empty"]);
});
