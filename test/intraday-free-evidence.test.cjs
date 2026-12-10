"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const B=require("../scripts/intraday-provider-balance.cjs"),I=require("../scripts/collect-intraday-offer-evidence.cjs"),Q=require("../src/individual-approval-artifact.cjs");
const now=Date.parse("2026-12-10T20:00:00Z"),iso=t=>new Date(t).toISOString();
test("fresh account headers must explicitly show zero cost",async()=>{
 const fetcher=async(u,opt)=>{a.equal(u.pathname,"/v4/sports");a.equal(opt.headers["x-api-key"],"fixture");return new Response(null,{status:200,headers:{"x-requests-used":"5000","x-requests-remaining":"15000","x-requests-last":"0"}});};
 const r=await B.balance("fixture",fetcher,()=>now);a.equal(r.status,"free_balance_verified");a.equal(r.remaining,15000);
 const b=B.budget(r,now,{resetAt:"2027-01-01T00:00:00Z",otherCommittedCredits:0});a.equal(b.authorizedPaidCredits,0);a.equal(b.protectedReserve,2000);a.ok(b.morningAllocation>0);
 a.equal(B.budget(r,now,{}).unallocatedCredits,0);
 const invalid=await B.balance("fixture",async()=>new Response(null,{status:200}),()=>now);a.equal(invalid.status,"balance_unverified");
});
test("intraday queue restricts free sources, open Goblins and native variants",()=>{
 const r={platform:"PrizePicks",sport:"NHL",offerId:"one",line:2.5,tier:"goblin",asOf:iso(now-3600000),startAt:iso(now+7200000),pHigher:{v1:.8}};
 const doc={kind:"restricted_challenger_pregame_v1",readbackAt:iso(now-3500000),rows:[r,{...r,offerId:"nba",sport:"NBA"},{...r,offerId:"demon",tier:"demon"}]};
 a.deepEqual(I.targets([doc],now).map(x=>x.offerId),["one"]);
 a.equal(I.targets([{...doc,rows:[r,{...r,line:3.5}]}],now).length,0);
});
test("qualification core abstains without independently qualified exact revision slice",()=>{
 a.equal(Q.produce({},now).rows.length,0);
 a.equal(Q.qualify({qualified:true,slates:10,rows:300,modelRevision:"v1"},{sport:"nhl",marketId:"sog"},{modelRevision:"v1"}),false);
});
test("no candidate means no native or partner requests",async()=>{
 let calls=0;const r=await I.run({}, {now:()=>now,snapshots:async()=>[],pullPartner:async()=>{calls++;throw Error();},pullUnderdog:async()=>{calls++;throw Error();}});
 a.equal(r.status,"no_open_candidates");a.equal(calls,0);
});

test("approval join requires the exact offer key and full independent qualifying slice",()=>{
 const offer={book:"prizepicks",sport:"nhl",tier:"goblin",source:"partner-api.prizepicks.com",derivedPublicationAuthorized:true,restricted:false,positiveParticipationVerified:true,
  providerOfferId:"p1",playerId:"player1",eventId:"event1",marketId:"sog",scope:"full_game",player:"Example Player",opponent:"TOR",market:"Shots on goal",side:"Higher",line:2.5,originalPlatformVerified:true,exactCurrentOfferVerified:true,active:true,playerIdentityVerified:true,eventIdentityVerified:true,gameStartVerified:true,evidenceSha256:"a".repeat(64),verifiedAt:iso(now-60000),gameStartAt:iso(now+7200000)};
 const model={offerKey:Q.offerKey(offer),calibrated:true,modelApproved:true,calibrationEvidenceSha256:"b".repeat(64),modelRevision:"c".repeat(40),offerEvidenceSha256:offer.evidenceSha256,projection:4,probability:.8,confidence:"High",evidenceSummary:"Fixture only",dataObservedAt:iso(now-60000)};
 const slice={evidenceSha256:model.calibrationEvidenceSha256,modelRevision:model.modelRevision,platform:"PrizePicks",tier:"goblin",sport:"NHL",market:"sog",qualified:true,slates:10,rows:300,brier:.15,historicalBrier:.2,calibrationError:.02,brierDiffVsHistorical:{ci95:[-.07,-.01]},generatedAt:iso(now-3600000)};
 const review={offerKey:Q.offerKey(offer),individualResearchEligible:true,existingGatesPassed:true,offerEvidenceSha256:offer.evidenceSha256,calibrationEvidenceSha256:model.calibrationEvidenceSha256,modelRevision:model.modelRevision,reviewEvidenceSha256:"d".repeat(64),reviewedAt:iso(now-1000)};
 const args={offers:[offer],forecasts:[model],slices:[slice],reviews:[review]};
 a.equal(Q.produce(args,now).rows.length,1);
 a.equal(Q.produce({...args,offers:[{...offer,providerOfferId:"p2"}]},now).rows.length,0);
 a.equal(Q.produce({...args,slices:[{...slice,rows:299}]},now).rows.length,0);
 a.equal(Q.produce({...args,offers:[{...offer,positiveParticipationVerified:false}]},now).rows.length,0);
 a.equal(Q.produce(args,now+16*60000).rows.length,0);
});
