"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {run,namedPartnerRows}=require("../scripts/multisport-board-model-intake.cjs");
const {validate}=require("../src/public-multisport-research-contract.cjs");
const at="2026-12-03T22:00:00Z",rev="a".repeat(40),hash="b".repeat(64),obs="2026-12-03T17:28:00Z";
test("all 16 sport/platform scopes report independently, missing offers never get external predictions",async()=>{
 const d=await run({}, {at,revision:rev,load:async()=>[]});
 a.equal(d.coverage.length,16);a.ok(d.coverage.every(x=>x.status==="no_verified_capture"));a.equal(d.rows.length,0);a.equal(d.externalPredictionFallback,false);validate(d,Date.parse(at));
});
test("manual capture evaluates once per platform/sport/digest and preserves failed scopes",async()=>{
 const x={platform:"PrizePicks",sport:"NHL",r:{sha256:hash,count:2},d:{}};
 let n=0;
 const d=await run({}, {at,revision:rev,load:async()=>[x,x,{platform:"Underdog",sport:"CS2",status:"capture_unavailable"}],evalScope:async()=>{n++;return {result:{platform:"PrizePicks",sport:"NHL",status:"evaluated"},named:[]};}});
 a.equal(n,1);a.equal(d.results.length,2);a.equal(d.coverage.find(x=>x.sport==="NHL"&&x.platform==="PrizePicks").status,"research_evaluated");
});
test("only owner-authorized partner derived fields pass, historical estimates cannot be promoted",async()=>{
 const x={platform:"PrizePicks",sport:"NHL",d:{source:"partner-api.prizepicks.com"},r:{observedAt:obs,sha256:hash}};
 const o={offerId:"hidden",market:"sog",line:1.5,tier:"goblin",side:"Higher",rawOutcomeMass:.6,startAt:"2026-12-04T02:00:00Z",private:"hidden"};
 const source=[{offerId:"hidden",identity:{player:"Example Player"}}];
 const rows=namedPartnerRows(x,[o],source,at);
 a.equal(rows.length,1);a.ok(!JSON.stringify(rows).includes("hidden"));a.equal(namedPartnerRows({...x,platform:"Underdog"},[o],source,at).length,0);
 const d=await run({}, {at,revision:rev,load:async()=>[]});d.rows=rows;validate(d,Date.parse(at));
 a.throws(()=>validate({...d,rows:[{...rows[0],calibrated:true}]},Date.parse(at)));
 a.throws(()=>validate({...d,rows:[{...rows[0],offerId:"leak"}]},Date.parse(at)));
});

test("same-day manual report preserves exact run IDs for later archive-only replays",()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{previousManualRuns}=require("../scripts/multisport-board-model-intake.cjs");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"manual-run-index-"));try{
  const file=path.join(dir,"report.json");fs.writeFileSync(file,JSON.stringify({kind:"public_multisport_board_model_research_v1",generatedAt:at,results:[{lane:"manual",observedAt:obs,sourceRun:"123"},{lane:"manual",observedAt:obs,sourceRun:"123"},{lane:"manual",observedAt:obs,sourceRun:"invalid"}]}));
  a.deepEqual(previousManualRuns(file,at),["123"]);a.deepEqual(previousManualRuns(file,"2026-12-05T22:00:00Z"),[]);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("secondary Odds API research persists its manual run and cannot leak or promote data",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{previousManualRuns}=require("../scripts/multisport-board-model-intake.cjs");
 const x={source:"The Odds API",sport:"NBA",lane:"manual",sourceRun:"456",observedAt:obs,archiveEvents:2,sourceRows:12,matchedEvents:1,modelRows:6,originalPlatformVerified:false,modelApproved:false,calibrated:false};
 const d=await run({}, {at,revision:rev,load:async()=>[],loadOdds:async()=>[x]});validate(d,Date.parse(at));
 for(const change of [{player:"private"},{calibrated:true},{modelApproved:true},{originalPlatformVerified:true},{modelRows:13},{observedAt:"2026-12-05T22:00:00Z"}])a.throws(()=>validate({...d,oddsResearch:[{...x,...change}]},Date.parse(at)));
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"odds-manual-index-"));try{
  const file=path.join(dir,"report.json");fs.writeFileSync(file,JSON.stringify(d));a.deepEqual(previousManualRuns(file,at),["456"]);a.deepEqual(previousManualRuns(file,"2026-12-05T22:00:00Z"),[]);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("unreadable scheduled and manual Odds receipts remain valid counts-only failure reports",async()=>{
 const d=await run({read:async()=>{throw Error("unreadable");}}, {at,revision:rev,load:async()=>[],priorRuns:["456"]});
 a.equal(d.oddsResearch.length,5);a.equal(d.oddsResearch.filter(x=>x.lane==="manual").length,3);a.ok(d.oddsResearch.every(x=>x.status==="source_or_model_receipt_unverified"));validate(d,Date.parse(at));
});

test("verified December 3 manual capture can be rediscovered only on its Pacific observation date",()=>{
 const {recoveredManualRuns}=require("../scripts/multisport-board-model-intake.cjs");
 a.deepEqual(recoveredManualRuns("2026-12-04T01:00:00Z"),["47230642405"]);a.deepEqual(recoveredManualRuns("2026-12-04T16:00:00Z"),[]);
});

test("later identity diagnostic never changes original offer clock or becomes a forecast",()=>{
 const {laterIdentityDiagnostics}=require("../scripts/multisport-board-model-intake.cjs");
 const source=[{offerId:"p",providerPlayerId:"p",providerEventId:"g",identity:{sport:"NFL",player:"Example Player",team:"LAR",opponent:"KC",startAt:"2026-12-04T03:00:00Z",observedAt:obs}}];
 const events=[{sport:"NFL",eventId:"g",source:"Independent schedule and roster archive",startAt:source[0].identity.startAt,observedAt:"2026-12-03T21:00:00Z",teams:[{code:"LAR"},{code:"KC"}],roster:[{playerId:"id",name:"Example Player",team:"LAR"}]}];
 const r=laterIdentityDiagnostics(source,"NFL",events,obs,at);a.equal(r.matched,1);a.equal(r.prospectiveFreeze,false);a.equal(source[0].identity.observedAt,obs);
});

test("clock diagnostics distinguish explicit NFL aliases and shifted start times without qualifying them",()=>{
 const {eventClockDiagnostics}=require("../scripts/multisport-board-model-intake.cjs");
 const e={sport:"NFL",eventId:"g",observedAt:obs,startAt:"2026-12-04T03:00:00Z",teams:[{code:"JAX"},{code:"WAS"}]};
 const o={identity:{team:"JAC",opponent:"WSH",startAt:e.startAt}};
 const x=eventClockDiagnostics([o,{identity:{...o.identity,startAt:"2026-12-04T03:15:00Z"}},{identity:{...o.identity,startAt:"2026-12-04T08:00:00Z"}},{identity:{...o.identity,opponent:"SEA"}}],"NFL",[e],at);
 a.equal(x.recognizedAliasExactClock,1);a.equal(x.samePairWithin30Minutes,1);a.equal(x.samePairWithinOneDay,1);a.equal(x.noTeamPair,1);
});

test("December 3 legacy NBA fallback receipt requires owner claim and actual archive, never native offer identity",async()=>{
 const {oddsEvidence}=require("../scripts/multisport-board-model-intake.cjs");
 const base="morning/2026-12-03/09/odds-dfs/",p={date:"2026-12-03",targetSlot:"09",archiveLane:"odds-dfs",trigger:"push",manualFallback:"dec03_nba_only",priorManualDigest:hash,originalOfferIdsVerified:false,rawRowsPublished:0,startedAt:obs,finishedAt:obs,scheduledCaptureVerified:false,events:[]};
 const x=await oddsEvidence({read:async k=>k===base+"dec03-nba-owner-receipt.json"?Buffer.from(JSON.stringify(p)):null},"2026-12-03",at,[]);
 a.deepEqual(x,[{source:"The Odds API",sport:"NBA",lane:"manual",status:"source_or_model_receipt_unverified"}]);
});

test("game-day context uses original observation time and stores restricted contextual fields only",async()=>{
 const {actualOfferContext}=require("../scripts/multisport-board-model-intake.cjs");
 const offer={eventId:"g",playerId:"p",team:"TOR",opponent:"BOS",startAt:"2026-12-04T03:00:00Z",headToHead:{n:2},historicalSeasons:{2026:{n:3}},historicalWorkload:{unit:"minutes",n:3,mean:25}};
 const event={sport:"NBA",eventId:"g",startAt:offer.startAt,observedAt:obs,roster:[{playerId:"p",team:"TOR",position:"G"}]};
 const x=await actualOfferContext({},"NBA",[offer],[event],[],obs,async(_,board,rows)=>{a.equal(board.observedAt,obs);a.equal(rows[0].position,"G");a.equal(rows[0].historyContext.recentRecordedWorkload.average,25);rows[0].independentContext={positiveParticipationVerified:false};return {rows:1,headToHead:1,positiveParticipation:0};});
 a.equal(x.offerCount,1);a.equal(x.headToHead,1);a.equal(x.rows,undefined);a.equal(offer.independentContext.positiveParticipationVerified,false);
});
