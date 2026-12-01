"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{persist,recent,qualified,run}=require("../scripts/datasportsapi-r2-intake.cjs");
const at="2026-12-01T05:00:00Z",clock=()=>at,h="a".repeat(64),j="b".repeat(64),k="c".repeat(64);
const doc={kind:"datasportsapi_restricted_game_archive_v1",source:"DataSportsAPI",observedAt:"2026-12-01T04:59:00Z",publicRedistributionAllowed:false,report:{paidEndpointsCalled:0},pendingLineups:[],rows:[{title:"DOTA2",providerFixtureId:"1",providerGameId:"2",providerCompleted:true,mapOrdinal:1,startsAt:"2026-11-30T22:00:00Z",durationSeconds:1800,players:[{providerPlayerId:"3",providerTeamId:"4",kills:11,assists:4,deaths:2}]}]};
function memory(){const m=new Map();return {m,read:async k=>m.get(k),putIfAbsent:async(k,v)=>{if(m.has(k))return false;m.set(k,v);return true;}}}
test("immutable restricted archive readback; no provider fetch on deploy",async()=>{
 const a=memory(),r=await persist(a,Buffer.from(JSON.stringify(doc)),clock),v=await recent(a,at);
 assert.equal(v.length,1);assert.equal(v[0].digest,r.digest);
 assert.equal((await run(a,{GITHUB_EVENT_NAME:"push"},clock)).requests,0);
 const key=[...a.m.keys()].find(k=>k.endsWith(r.digest+".json"));a.m.set(key,Buffer.from("{}"));await assert.rejects(()=>recent(a,at),/provider_digest/);
});
test("provider data cannot qualify without independently verified map and exact counts",()=>{
 const x={title:"DOTA2",playerId:"canonical-player",teamId:"canonical-team",opponentId:"canonical-other",seriesId:"series",mapId:"map",sourceId:"independent-final",sourceUrl:"https://example.test/final",ruleset:"dota-v1",mapIndex:1,final:true,participationVerified:true,professional:true,identityVerified:true,startAt:"2026-11-30T22:00:00Z",endAt:"2026-11-30T22:30:00Z",observedAt:"2026-11-30T23:00:00Z",exposure:30,exposureUnit:"minutes",stats:{kills:11,deaths:2,assists:4},sourceAuthorized:true,officialFinalVerified:true,scoringContractVerified:true,sourceDocumentSha256:j,scheduleDispositionVerified:true,chronobreakResolved:true,forfeit:false,playedFullMap:true};
 const row={map:x,providerFixtureId:"1",providerGameId:"2",providerPlayerId:"3",providerTeamId:"4",rosterEvidenceSha256:k,eventEvidenceSha256:k,ordinalEvidenceSha256:k};
 const review={kind:"datasportsapi_independent_map_review_v1",sourceAuthorized:true,independentReviewVerified:true,nativeArchiveDigest:h,sourceDocumentSha256:j,reviewedAt:at,rows:[row]};
 const n=[{doc,digest:h,knownAt:at}];
 assert.equal(qualified(n,review,k,at),null); // evidence cannot be the review itself
 const other="d".repeat(64);
 assert.equal(qualified(n,review,other,at).rows.length,1);
 assert.equal(qualified(n,{...review,independentReviewVerified:false},other,at),null);
 assert.equal(qualified(n,{...review,rows:[{...row,map:{...x,stats:{kills:12}}}]},other,at),null);
 assert.equal(qualified(n,{...review,rows:[{...row,map:{...x,mapIndex:2}}]},other,at),null);
});
