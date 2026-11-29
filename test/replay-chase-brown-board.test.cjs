"use strict";
const test=require("node:test"),a=require("node:assert/strict"),{link}=require("../scripts/replay-chase-brown-board.cjs");
const {COLUMNS,SOURCE}=require("../src/partner-prizepicks-board.cjs"),{sha}=require("../scripts/morning-board-identity-join.cjs");
const offer={projectionId:"synthetic",providerPlayerId:"pp-test-player",player:"Chase Brown",team:"CIN",position:"RB",
 providerGameId:"pp-test-event",eventStartsAt:"2026-11-29T18:00:00Z",opponent:"NO",market:"Rush Yards",line:60.5,
 tier:"standard",offeredWagerTypes:"under_or_over",lineUpdatedAt:"2026-11-29T14:00:00Z",status:"pre_game",isLive:false,inGame:false,period:"Full",combo:false};
function go(chron,overrides={}){
 const at=chron==="06"?"2026-11-29T14:28:25.737Z":"2026-11-29T17:23:43.921Z",r={...offer,...overrides};
 const b=Buffer.from(JSON.stringify({kind:"original_partner_projection_snapshot_v1",sport:"NFL",observedAt:at,source:SOURCE,
  nativeAppEntitlementVerified:false,columns:COLUMNS,rows:[COLUMNS.map(k=>r[k]??null)]}));
 return link(b,{observedAt:at,count:1,digest:sha(b),runId:"fixture"});
}
test("actual historical coverage is bounded by each synthetic board's capture clock",()=>{
 const early=go("06"),late=go("09");
 a.equal(early.linkedOffers,1);a.equal(late.linkedOffers,1);
 a.deepEqual(early.missingHistorySeasons,[2023]);a.deepEqual(late.missingHistorySeasons,[]);
 a.ok(late.historyRecords>early.historyRecords);
 a.equal(late.detail.results[0].identityLink.playerId,"00-0038597");
 a.equal(late.detail.results[0].line,60.5);
 a.equal(late.detail.appAvailabilityVerified,false);
});
test("wrong game clock, partial scope or a postcapture update never links",()=>{
 for(const v of [{eventStartsAt:"2026-11-29T19:00:00Z"},{period:"1H"},{lineUpdatedAt:"2026-11-29T17:40:00Z"}])
  a.equal(go("09",v).linkedOffers,0);
});
