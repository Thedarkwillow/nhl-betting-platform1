"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{advancedResearch}=require("../scripts/report-model-qualification.cjs");
const heap={available:()=>2e9,collect:()=>{}},t=Date.parse("2026-12-22T08:00:00Z");
test("advanced-context research reuses the loaded evidence and publishes counts without a live weight",()=>{
 const rev=c=>c.repeat(16),q={platform:"PrizePicks",sport:"NBA",tier:"standard",market:"points",offerId:"x",line:12.5,asOf:"2026-12-21T20:00:00Z",startAt:"2026-12-21T23:00:00Z"};
 const snap={kind:"restricted_challenger_pregame_v1",readbackAt:"2026-12-21T20:30:00Z",revisions:{v4:rev("a")},rows:[{...q,pHigher:{v4:.51}}]};
 const rescore={kind:"restricted_v5_pregame_rescore_v1",clock:"2026-12-21T21:00:00Z",completedAt:"2026-12-21T21:01:00Z",readbackAt:"2026-12-21T21:02:00Z",revisions:{v5_pregame:rev("b")},
  rows:[{...q,pHigher:{v5_pregame:.52},snapshotReadbackAt:snap.readbackAt,v4Archived:.51,v5Inputs:{advancedRevision:"v5_multisport_context_v3",advanced:{opponentDefense:.6},abstain:false}}]};
 const grade={...q,actual:13,outcome:"higher",playerId:"1",eventId:"2",period:"full",officialFinalAt:"2026-12-22T02:00:00Z"};
 const r=advancedResearch([snap,rescore],[grade],t,heap);
 a.equal(r.status,"research_evaluated");a.equal(r.admitted,1);a.equal(r.modelApproved,false);
 a.equal(r.results[0].status,"insufficient_independent_sample");a.equal(r.results[0].productionWeight,0);
 a.doesNotMatch(JSON.stringify(r),/"(playerId|eventId|offerId|player)"/);
});
test("low heap or an audit error leaves an explicit held section",()=>{
 a.equal(advancedResearch([],[],t,{...heap,available:()=>1e8}).status,"skipped_insufficient_heap");
 const r=advancedResearch([],[],t,{...heap,audit:()=>{throw Error("x");}});a.equal(r.status,"advanced_research_failed");a.deepEqual(r.results,[]);
 a.equal(advancedResearch([],[],t,heap).status,"no_eligible_archived_advanced_inputs");
});
