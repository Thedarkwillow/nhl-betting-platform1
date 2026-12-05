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
 a.equal(d.oddsResearch.length,4);a.equal(d.oddsResearch.filter(x=>x.lane==="manual").length,2);a.ok(d.oddsResearch.every(x=>x.status==="source_or_model_receipt_unverified"));validate(d,Date.parse(at));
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

test("archived profile derives exact-threshold windows, H2H and streak, without raw identifiers",async()=>{
 const {historicalProfile}=require("../src/archived-tier-threshold-research.cjs"),{validProfile}=require("../src/public-multisport-research-contract.cjs");
 const h=[3,2,1,4,5,0,6].map((value,i)=>({value,season:2026,opponent:i%2?"A":"B",workload:{unit:"minutes",value:20+i},privateId:"hidden"}));
 const profile=historicalProfile(h,2,"B");a.equal(validProfile(profile),true);a.deepEqual(profile.windows[0],{limit:5,n:5,higher:3,lower:1,tie:1,mean:3});
 a.equal(profile.windows[2].n,7);a.equal(profile.headToHead.n,4);a.deepEqual(profile.streak,{outcome:"higher",n:1});a.ok(!JSON.stringify(profile).includes("hidden"));
 a.equal(validProfile({...profile,workload:{...profile.workload,playerId:"hidden"}}),false);a.equal(validProfile({...profile,windows:profile.windows.map(x=>({...x,higher:x.higher+1}))}),false);
 const x={platform:"PrizePicks",sport:"NHL",d:{source:"partner-api.prizepicks.com"},r:{observedAt:obs,sha256:hash}};
 const o={offerId:"hidden",market:"sog",line:2,tier:"standard",side:"Higher",rawOutcomeMass:.6,startAt:"2026-12-04T02:00:00Z",historyProfile:profile};
 const rows=namedPartnerRows(x,[o],[{offerId:"hidden",identity:{player:"Example Player"}}],at);
 const d=await run({}, {at,revision:rev,load:async()=>[]});d.rows=rows;validate(d,Date.parse(at));a.equal(rows[0].historyProfile.windows[0].n,5);
 a.throws(()=>validate({...d,rows:[{...rows[0],historyProfile:{...profile,playerId:"private"}}]},Date.parse(at)));
});

test("archive browser filters only authorized historical rows; no qualified or third-party rows",()=>{
 const {rows}=require("../assets/archived-player-profiles.js");
 const x={platform:"PrizePicks",source:"partner-api.prizepicks.com",archivalOnly:true,notRecommendation:true,researchOnly:true,calibrated:false,historyProfile:{},player:"Example Player",sport:"NHL",market:"sog",line:1.5,tier:"standard"};
 const d={kind:"public_multisport_board_model_research_v1",ownerApprovedDerivedPartnerPublication:true,researchOnly:true,modelApproved:false,calibrated:false,rows:[x,{...x,platform:"Underdog"},{...x,calibrated:true},{...x,historyProfile:null}]};
 a.deepEqual(rows(d,{sport:"NHL",player:"example",tier:"standard"}),[x]);a.equal(rows(d,{sport:"NBA"}).length,0);a.equal(rows({...d,ownerApprovedDerivedPartnerPublication:false}).length,0);
});

test("December 4 recovery pointer retains original manual archive and compact profile report fits publisher limit",async()=>{
 const {recoveredManualRuns,serializePublicReport}=require("../scripts/multisport-board-model-intake.cjs");
 a.deepEqual(recoveredManualRuns("2026-12-05T06:10:00Z"),["47487386169"]);a.deepEqual(recoveredManualRuns("2026-12-05T08:00:00Z"),[]);
 const {historicalProfile}=require("../src/archived-tier-threshold-research.cjs");
 const h=Array.from({length:80},(_,i)=>({value:i%13,season:2026-i%4,opponent:i%2?"A":"B",workload:{unit:"minutes",value:24+i%12}}));
 const profile=historicalProfile(h,5.5,"B");
 const x={platform:"PrizePicks",sport:"NHL",d:{source:"partner-api.prizepicks.com"},r:{observedAt:obs,sha256:hash}};
 const o={offerId:"hidden",market:"sog",line:5.5,tier:"standard",side:"Higher",rawOutcomeMass:.6,startAt:"2026-12-04T02:00:00Z",historyProfile:profile};
 const [row]=namedPartnerRows(x,[o],[{offerId:"hidden",identity:{player:"Example Player"}}],at);
 const d=await run({}, {at,revision:rev,load:async()=>[]});d.rows=Array.from({length:5111},()=>({...row}));
 const raw=serializePublicReport(d);a.equal(JSON.parse(raw).rows.length,5111);a.ok(Buffer.byteLength(raw)<8e6);
 require("../scripts/publish-pickfinder-derived.cjs").validate(raw,"data/multisport-board-model-research.json",Date.parse(at));
});

test("archive browser filters selected historical window and side, with ties excluded and no invented rates",()=>{
 const {rows,windowStats}=require("../assets/archived-player-profiles.js");
 const x={platform:"PrizePicks",source:"partner-api.prizepicks.com",archivalOnly:true,notRecommendation:true,researchOnly:true,calibrated:false,historyProfile:{windows:[{limit:10,n:10,higher:6,lower:2,tie:2},{limit:5,n:5,higher:2,lower:1,tie:2}]},player:"Example Player",sport:"NHL",market:"sog",line:2,tier:"standard",side:"Higher"};
 const y={...x,side:"Lower"},d={kind:"public_multisport_board_model_research_v1",ownerApprovedDerivedPartnerPublication:true,researchOnly:true,modelApproved:false,calibrated:false,rows:[x,y]};
 a.deepEqual(windowStats(x,10),{n:10,hits:6,misses:2,ties:2,rate:.75});a.equal(windowStats(y,10).rate,.25);
 a.deepEqual(rows(d,{market:"sog",side:"Higher",window:10,minSample:10,minRate:75}),[x]);
 a.equal(rows(d,{window:5,minSample:10}).length,0);a.equal(rows(d,{window:10,minRate:76}).length,0);
 a.equal(windowStats({...x,historyProfile:{windows:[{limit:5,n:5,higher:0,lower:0,tie:5}]}},5).rate,null);
 a.deepEqual(rows(d,{window:10,sort:"historical"}),[x,y]);
});

test("verified archive movement counts same-day source changes without assuming removal or true close",async()=>{
 const {archiveMovement}=require("../scripts/multisport-board-model-intake.cjs"),{COLUMNS}=require("../src/partner-prizepicks-board.cjs");
 const p=(id,line,extra={})=>COLUMNS.map(k=>({projectionId:id,providerPlayerId:"player-id",providerGameId:"game-id",eventStartsAt:"2026-12-04T03:00:00Z",market:"Shots",period:"Full",line,tier:"standard",offeredWagerTypes:"under_or_over",status:"pre_game",...extra})[k]??null);
 const make=(rows,observedAt,sha256)=>({platform:"PrizePicks",sport:"NHL",r:{observedAt,readbackAt:observedAt,sha256},d:{source:"partner-api.prizepicks.com",rows}});
 const a0=make([p("one",2.5),p("gone",1.5),p("conflict",1.5)],obs,hash),b0=make([p("one",3.5),p("new",2),p("conflict",1.5,{providerPlayerId:"other"})],"2026-12-03T20:00:00Z","c".repeat(64));
 const m=archiveMovement([a0,b0],at);a.equal(m.length,1);a.deepEqual(m[0].counts,{earlierRows:3,laterRows:3,comparable:1,scopeConflicts:1,earlierOnlyUnverified:1,laterOnlyObserved:1,lineChanged:1,tierChanged:0,sideChanged:0,multiplierChanged:0});
 a.equal(m[0].trueCloseVerified,false);a.equal(m[0].removalsVerified,false);a.ok(!JSON.stringify(m).includes("player-id"));a.deepEqual(archiveMovement([a0],at),[]);a.deepEqual(archiveMovement([a0,b0],"2026-12-03T19:00:00Z"),[]);
 const d=await run({}, {at,revision:rev,load:async()=>[]});d.movement=m;validate(d,Date.parse(at));
 a.throws(()=>validate({...d,movement:[{...m[0],removalsVerified:true}]},Date.parse(at)));
 a.throws(()=>validate({...d,movement:[{...m[0],counts:{...m[0].counts,lineChanged:2}}]},Date.parse(at)));
});
test("Underdog movement distinguishes unchanged side identities from payout multiplier changes",()=>{
 const {archiveMovement}=require("../scripts/multisport-board-model-intake.cjs");
 const row=(multiplier,sideId="selection")=>({offerId:"hidden",providerPlayerId:"p",providerEventId:"e",scope:{market:"kills",period:"map"},native:{startAt:"2026-12-04T03:00:00Z",sourceMarket:"kills",displayMarket:"Map 1 Kills",threshold:12.5,lineType:"variant",sides:[{side:"higher",id:sideId,payoutMultiplier:multiplier}]}});
 const make=(row,observedAt,sha256)=>({platform:"Underdog",sport:"CS2",r:{observedAt,readbackAt:observedAt,sha256},d:{source:"https://api.underdogfantasy.com/v1/over_under_lines",rows:[row]}});
 const first=make(row(1),obs,hash),last=make(row(1.2),"2026-12-03T20:00:00Z","c".repeat(64));
 a.equal(archiveMovement([first,last],at)[0].counts.multiplierChanged,1);
 const changed=archiveMovement([first,make(row(1.2,"other"),last.r.observedAt,last.r.sha256)],at)[0].counts;a.equal(changed.sideChanged,1);a.equal(changed.multiplierChanged,0);
});

test("derived challenger publication preserves baseline and excludes identifiers or promoted scores",async()=>{
 const x={platform:"PrizePicks",sport:"NHL",d:{source:"partner-api.prizepicks.com"},r:{observedAt:obs,sha256:hash}};
 const o={offerId:"hidden",market:"sog",line:2.5,tier:"standard",side:"Higher",rawOutcomeMass:.6,startAt:"2026-12-04T02:00:00Z",archivedContextOutcomeMass:.65,archivedContextRankWithinTier:1,archivedContextShadow:{revision:"independent_all_tier_context_archive_v1",knownThrough:obs,archivalOnly:true,approved:false,status:"paper_challenger",verifiedSpecialists:[{name:"positionShadow",digests:["secret"]}],components:[{name:"incumbent"},{name:"history"},{name:"matchup"}],missing:["positive_pregame_participation"],availability:{status:"unknown"}}};
 const [row]=namedPartnerRows(x,[o],[{offerId:"hidden",identity:{player:"Example Player"}}],at);
 a.equal(row.rawOutcomeMass,.6);a.equal(row.contextResearch.score,.65);a.equal(row.contextResearch.rank,1);a.equal(row.contextResearch.features,1);a.equal(row.contextResearch.components,7);a.equal(row.contextResearch.missing,16);a.ok(!JSON.stringify(row).includes("secret"));
 const d=await run({}, {at,revision:rev,load:async()=>[]});d.rows=[row];validate(d,Date.parse(at));
 a.throws(()=>validate({...d,rows:[{...row,contextResearch:{...row.contextResearch,playerId:"hidden"}}]},Date.parse(at)));
 a.throws(()=>validate({...d,rows:[{...row,contextResearch:{...row.contextResearch,score:2}}]},Date.parse(at)));
 a.throws(()=>validate({...d,rows:[{...row,contextResearch:{...row.contextResearch,features:32}}]},Date.parse(at)));
 const [withheld]=namedPartnerRows(x,[{...o,archivedContextShadow:{...o.archivedContextShadow,status:"withheld_official_status",availability:{status:"out"}}}],[{offerId:"hidden",identity:{player:"Example Player"}}],at);
 a.equal(withheld.contextResearch.score,null);a.equal(withheld.contextResearch.rank,null);
 validate({...d,rows:[withheld]},Date.parse(at));
});
