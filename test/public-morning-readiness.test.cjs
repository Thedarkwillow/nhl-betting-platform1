"use strict";
const {test}=require("node:test"), assert=require("node:assert/strict");
const {crosswalk,discovery,boardClock,boardReadiness}=require("../scripts/public-morning-readiness.cjs");
const now=Date.parse("2026-11-29T14:09:00Z"),official="2026-11-29T19:00:00Z",provider="2026-11-29T19:05:00Z";
const game={id:2026020390,homeTeam:{abbrev:"CHI"},awayTeam:{abbrev:"MIN"},startTimeUTC:official};
const board={gameWeek:[{games:[game]}]};
const event={id:"ab".repeat(16),sport_key:"icehockey_nhl",home_team:"Chicago Blackhawks",away_team:"Minnesota Wild",commence_time:provider};
test("official ordered clubs and timestamps match one original provider ID",()=>{
 const r=crosswalk(board,[event],now);
 assert.deepEqual(r.matched,[{nhlGameId:game.id,oddsApiEventId:event.id,home:"CHI",away:"MIN",nhlStart:official,providerStart:provider,pregameCutoff:new Date(official).toISOString()}]);
});
test("rejects swapped teams, big start discrepancy, duplicates and past events",()=>{
 for(const e of [{...event,home_team:event.away_team,away_team:event.home_team},{...event,commence_time:"2026-11-29T20:30:00Z"}])
  assert.equal(crosswalk(board,[e],now).noProviderMatch,1);
 assert.equal(crosswalk(board,[event,event],now).ambiguous,1);
 assert.equal(crosswalk(board,[event],Date.parse(provider)).matched.length,0);
});
test("only uses free events, proves zero from provider and doesn't expose token",async()=>{
 let seen=0;
 const r=await discovery("sensitive",{clock:()=>now,client:async u=>{
  seen++;const p=new URL(u);
  assert.ok(!p.pathname.includes("odds")&&!p.pathname.includes("historical"));
  return p.host==="api-web.nhle.com"?Response.json(board):Response.json([event],{headers:{"x-requests-last":"0"}});
 }});
 assert.equal(r.oddsCredits,0);assert.equal(r.matched.length,1);assert.equal(seen,2);
 assert.doesNotMatch(JSON.stringify(r),/sensitive/);
});
test("actual Pacific slot must match trigger, including DST",()=>{
 assert.equal(boardClock(now,{event:"schedule",cron:"7 6 * * *"}).sameWindow,true);
 assert.equal(boardClock(now,{event:"schedule",cron:"7 9 * * *"}).sameWindow,false);
 assert.equal(boardClock(now,{event:"push"}).sameWindow,false);
 assert.equal(boardClock(Date.parse("2026-07-01T13:09:00Z"),{event:"schedule",cron:"7 6 * * *"}).sameWindow,true);
});
test("fresh metadata cannot qualify actual capture",()=>{
 const quota={remainingRequests:500,usageUnit:"requests",resetAt:"2026-12-01T00:00:00Z"};
 const result={platform:"PrizePicks",status:"authenticated_independent_metadata",quota,traditionalSportRows:["NBA","NHL","NFL"].map(code=>({code,offers:15,freshnessVerified:true,sourceStatus:"live"}))};
 const [s]=boardReadiness([result],now);
 assert.equal(s.ready,false);assert.equal(s.sportStatus.NHL.status,"fresh_nonempty_metadata");assert.equal(s.originalOffersArchived,0);
 assert.ok(s.blockers.includes("november_metered_lock"));
});

test("credit-mode PrizePicks reports actual balance but cannot authorize automatic consumption",()=>{const result={platform:"PrizePicks",status:"authenticated_independent_metadata",chargedCredits:0,quota:{remainingRequests:100,remainingCredits:100,usageUnit:"credits",resetAt:"2027-01-01T00:00:00Z"},traditionalSportRows:[]};const at=Date.parse("2026-12-02T14:09:00Z");const [s]=boardReadiness([result],at);assert.equal(s.quotaVerified,true);assert.equal(s.quotaUnit,"credits");assert.equal(s.remaining,100);assert.equal(s.ready,false);assert.ok(s.blockers.includes("credit_mode_automatic_capture_not_authorized"));assert.equal(require("../scripts/capture-public-morning-boards.cjs").allocate(result,new Date(at).toISOString()).status,"credit_mode_automatic_capture_not_authorized");});
