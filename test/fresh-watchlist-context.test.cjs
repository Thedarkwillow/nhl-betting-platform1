"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),B=require("../scripts/fresh-watchlist-board.cjs"),F=require("../scripts/fresh-watchlist-context.cjs"),L=require("../src/early-line-ledger.cjs"),{COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const T=Date.parse("2026-12-21T03:42:00Z"),Q=900000,iso=t=>new Date(t).toISOString();
const revision="a".repeat(40);
function archive(){const m=new Map();return {m,async read(k){return m.get(k)??null;},async putIfAbsent(k,v){if(m.has(k))return false;m.set(k,Buffer.from(v));return true;}};}
function observation(s,t,id="p",line=2.5){
 const q={projectionId:id,providerPlayerId:"player",providerGameId:"game",player:"Player",team:"BOS",opponent:"TOR",period:"Full",market:"Points",tier:"standard",status:"pre_game",offeredWagerTypes:"under_or_over",
  eventStartsAt:iso(T+4*3600000),line,inGame:false,isLive:false,combo:false};
 const row=COLUMNS.map(k=>q[k]??null);
 return {...L.fromPartnerTuple(s,row,COLUMNS,iso(t)),observedAt:iso(t)};
}
async function capture(arc,t,observations,special={}){
 const scopes=B.SPORTS.map(s=>({scope:"PrizePicks|"+s,status:special[s]??"ok",at:iso(t),sourceRows:observations.filter(o=>o.sport===s).length,pregame:observations.filter(o=>o.sport===s).length}));
 return B.capture(arc,{startedAt:iso(t),observations,scopes,now:()=>t+1000});
}
test("fresh board archives exact original tuples for all three sports, unchanged offers included",async()=>{
 const arc=archive(),obs=B.SPORTS.map(s=>observation(s,T));const cap=await capture(arc,T,obs);
 a.equal(cap.status,"fresh_watchlist_board_readback_verified");a.equal(cap.entries.length,3);
 const got=await B.load(arc,iso(T+5000));
 a.equal(got.status,"manifest_verified");a.equal(got.inputs.length,3);
 for(const x of got.inputs){a.deepEqual(x.d.rows,[obs.find(o=>o.sport===x.sport).source]);a.equal(x.r.observedAt,iso(T));a.equal(x.d.originalAppVerified,false);a.equal(x.lane,"early_line_watchlist");}
 const next=await capture(arc,T+Q,B.SPORTS.map(s=>observation(s,T+Q)));
 a.equal(next.entries.reduce((n,x)=>n+x.count,0),3);
 a.equal((await B.load(arc,iso(T+Q+5000))).inputs[0].r.observedAt,iso(T+Q));
});
test("latest failed or empty scope supersedes previous offer; changed line is kept exactly",async()=>{
 const arc=archive();await capture(arc,T,B.SPORTS.map(s=>observation(s,T)));
 await capture(arc,T+Q,[observation("NBA",T+Q,"p",3.5)],{NFL:"rate_limited"});
 const f=await B.load(arc,iso(T+Q+3000));
 a.deepEqual(f.states,{NBA:"verified",NHL:"verified_empty",NFL:"source_unavailable"});
 a.equal(f.inputs.length,1);a.equal(f.inputs[0].d.rows[0][COLUMNS.indexOf("line")],3.5);
});
test("digest corruption and expired/future clocks cannot authorize a capture",async()=>{
 const arc=archive();await capture(arc,T,[observation("NBA",T)]);
 const key=[...arc.m.keys()].find(k=>k.includes("/NBA-"));arc.m.set(key,Buffer.from("{}"));
 const bad=await B.load(arc,iso(T+3000));a.equal(bad.states.NBA,"archive_unverified");a.equal(bad.inputs.length,0);
 a.equal((await B.load(arc,iso(T+3*Q))).status,"manifest_missing");
 await a.rejects(B.load(arc,iso(T-1000)),/fresh_manifest_contract/);
});
test("duplicate offer identity is held, never deduplicated into apparently valid proof",async()=>{
 const arc=archive();const o=observation("NHL",T);await capture(arc,T,[o,o]);
 const f=await B.load(arc,iso(T+4000));a.equal(f.states.NHL,"archive_unverified");a.equal(f.inputs.length,0);
});
test("source snapshot uses no overwrite on repeated slots",async()=>{
 const arc=archive();await capture(arc,T,[observation("NBA",T)]);
 const twice=await capture(arc,T+2000,[observation("NBA",T+2000,"new")]);a.equal(twice.status,"slot_already_archived");
 a.equal((await B.load(arc,iso(T+3000))).inputs[0].d.rows[0][COLUMNS.indexOf("projectionId")],"p");
});
test("fresh model intake receives same digest and exact quote clock and never claims approval",async()=>{
 const arc=archive();await capture(arc,T,B.SPORTS.map(s=>observation(s,T)));
 const v=await F.build(arc,{now:()=>T+5000,revision,evaluate:async(_a,x,at,rev,deps)=>{
  a.equal(rev,revision);a.equal(at,iso(T+5000));a.equal(typeof deps.contextTrial,"function");
  return {result:{sport:x.sport,platform:x.platform,status:"evaluated",sourceDigest:x.r.sha256,observedAt:x.r.observedAt,
    contextTrial:{eligible:1,lineupConditioned:{scored:1,changed:1,maxDelta:0.04},sportsbook:{matched:1,verifiedFit:0}}},named:[{sport:x.sport,sourceDigest:x.r.sha256,observedAt:x.r.observedAt}]};
 }});
 a.equal(v.status,"fresh_evaluated");a.equal(v.report.rows.length,3);a.equal(v.report.modelApproved,false);a.equal(v.report.calibrated,false);a.equal(v.evidence.NFL.lineupChanged,1);a.equal(v.evidence.NFL.verifiedFits,0);
});
test("score result that arrives after source age expires stays held",async()=>{
 const arc=archive();await capture(arc,T,[observation("NBA",T)]);let t=T+5000;
 const v=await F.build(arc,{now:()=>t,revision,evaluate:async(_a,x)=>{t=T+31*60000;return {result:{status:"evaluated",sourceDigest:x.r.sha256,observedAt:x.r.observedAt,platform:x.platform,sport:x.sport},named:[]};}});
 a.notEqual(v.report?.rows?.length,1);a.equal(v.stats.NBA,"scoring_expired");
});
test("newer manifest during evaluation invalidates older score instead of publishing",async()=>{
 const arc=archive();await capture(arc,T,[observation("NBA",T)]);let t=T+5000;
 const v=await F.build(arc,{now:()=>t,revision,evaluate:async(_a,x)=>{await capture(arc,T+Q,[observation("NBA",T+Q,"p",3.5)]);t=T+Q+5000;
  return {result:{status:"evaluated",sourceDigest:x.r.sha256,observedAt:x.r.observedAt,platform:x.platform,sport:x.sport},named:[{}]};}});
 a.equal(v.status,"snapshot_superseded");a.equal(v.report,undefined);
});
test("keeper requests existing Discord delivery only after nonempty verified snapshot and no active run",async()=>{
 const K=require("../scripts/early-line-keeper.cjs");const dispatched=[];let calls=0,active=false,t=T;
 const gh={runs:async file=>file==="discord-bot-destinations.yml"&&active?[{status:"in_progress",event:"schedule"}]:[],dispatch:async(f,i)=>{dispatched.push([f,i]);return true;}};
 const watch=async()=>{calls++;return {status:"recorded",watchlistBoard:{status:"fresh_watchlist_board_readback_verified",entries:[{sport:"NBA",status:"archive_readback_verified",count:5}]}};};
 const r=await K.keep({}, {gh,self:7,now:()=>t,sleep:async ms=>{t+=ms;active=true;},lifetime:Q,watch,log:()=>{}});
 a.equal(calls,2);a.equal(r.watchlistDispatches,1);a.equal(dispatched.filter(x=>x[0]==="discord-bot-destinations.yml").length,1);
});
test("bounded scoring failure leaves ordinary delivery process alive with no admitted report",async()=>{
 const arc=archive();await capture(arc,T,[observation("NBA",T)]);
 const v=await F.runBounded(arc,{now:()=>T+5000,runChild:async()=>{throw Error("timeout");}});
 a.equal(v.status,"scoring_timeout_or_unverified");a.deepEqual(v.inputs,[]);a.equal(v.report,undefined);
});
test("bounded child returns only derived research and original board is re-read by parent",async()=>{
 const arc=archive();await capture(arc,T,[observation("NBA",T)]);
 const v=await F.runBounded(arc,{now:()=>T+5000,runChild:async(p)=>{
  const f=await B.load(arc,iso(T+5000));require("node:fs").writeFileSync(p,JSON.stringify({status:"fresh_evaluated",manifestDigest:f.manifestDigest,report:{results:[],rows:[]}}));
 }});
 a.equal(v.inputs.length,1);a.equal(v.inputs[0].r.observedAt,iso(T));a.equal(v.status,"fresh_evaluated");
});
test("posted fresh offers remain exactly recoverable next day for official-final grading",async()=>{
 const arc=archive();await capture(arc,T,[observation("NBA",T)]);const old=(await B.load(arc,iso(T+5000))).inputs[0];
 await capture(arc,T+Q,[observation("NBA",T+Q,"p",3.5)]);
 const pick={sport:"NBA",sourceDigest:old.r.sha256,observedAt:old.r.observedAt};
 const x=await B.findArchived(arc,pick,T+86400000);a.equal(x.r.sha256,old.r.sha256);a.equal(x.d.rows[0][COLUMNS.indexOf("line")],2.5);
 a.equal(await B.findArchived(arc,{...pick,sourceDigest:"f".repeat(64)},T+86400000),null);
 const record=require("../scripts/goblin-watchlist-record.cjs");
 const ids=await record.resolveIdentities(arc,[{...pick,offerId:"p"}],{discover:async()=>[],convert:()=>[{offerId:"p"}],asOfIdentity:async()=>({events:[]}),exactOffers:()=>[{offerId:"p",playerId:"official",eventId:"g",startAt:iso(T+4*3600000)}]},"2026-12-20",T+86400000);
 a.equal(ids.get("p").playerId,"official");
});

test("one bounded serial retry uses a new verified manifest and never reuses superseded scores",async()=>{
 const arc=archive(),start=T+Q-5000;await capture(arc,T,[observation("NBA",T)]);
 let t=start,calls=0,budgets=[];
 const first=(await B.load(arc,iso(t))).manifestDigest;
 const outcome=await F.runBounded(arc,{now:()=>t,runChild:async(p,opt)=>{
  calls++;budgets.push(opt.timeout);
  if(calls===1){
   await capture(arc,T+Q,[observation("NBA",T+Q,"new",3.5)]);t=T+Q+10000;
   require("node:fs").writeFileSync(p,JSON.stringify({status:"snapshot_superseded",manifestDigest:first,stats:{NBA:"evaluated"}}));
  }else{
   const f=await B.load(arc,iso(t));a.notEqual(f.manifestDigest,first);
   require("node:fs").writeFileSync(p,JSON.stringify({status:"fresh_evaluated",manifestDigest:f.manifestDigest,report:{results:[],rows:[]}}));
  }
 }});
 a.equal(calls,2);a.equal(outcome.status,"fresh_evaluated");a.equal(outcome.inputs[0].d.rows[0][COLUMNS.indexOf("line")],3.5);
 a.ok(budgets[1]<budgets[0]);
});
test("empty, unchanged, second superseded or out-of-budget retry stays held",async()=>{
 for(const variant of ["empty","same","second","budget"]){
  const arc=archive(),start=T+Q-5000;await capture(arc,T,[observation("NBA",T)]);
  let t=start,calls=0;const first=(await B.load(arc,iso(t))).manifestDigest;
  const outcome=await F.runBounded(arc,{now:()=>t,runChild:async(p)=>{
   calls++;
   if(variant!=="same"&&calls===1){await capture(arc,T+Q,variant==="empty"?[]:[observation("NBA",T+Q)]);t=T+Q+10000;}
   if(variant==="budget")t=start+450000;
   const f=await B.load(arc,iso(t));
   require("node:fs").writeFileSync(p,JSON.stringify({status:"snapshot_superseded",manifestDigest:calls===1?first:f.manifestDigest}));
  }});
  a.equal(outcome.status,"snapshot_superseded");a.equal(outcome.report,undefined);a.deepEqual(outcome.inputs,[]);
  a.equal(calls,variant==="second"?2:1);
 }
});
test("supersession retry never starts within or across inclusive Pacific capture protection",async()=>{
 for(const at of ["2026-12-21T13:47:00Z","2026-12-21T15:40:00Z","2026-12-21T16:47:00Z","2026-12-21T18:40:00Z","2026-07-21T12:47:00Z"]){
  const t=Date.parse(at);let calls=0,loads=0;
  const v=await F.runBounded({}, {now:()=>t,load:async()=>({status:"manifest_verified",manifestDigest:(++loads===1?"a":"b").repeat(64),inputs:[{sport:"NBA"}]}),runChild:async p=>{
   calls++;require("node:fs").writeFileSync(p,JSON.stringify({status:"snapshot_superseded",manifestDigest:"a".repeat(64)}));
  }});
  a.equal(calls,1);a.equal(v.status,"snapshot_superseded");a.deepEqual(v.inputs,[]);
 }
});
test("parent recheck also retries a newly superseded child report, never publishing the first report",async()=>{
 const arc=archive();let t=T+Q-5000,calls=0;await capture(arc,T,[observation("NHL",T)]);
 const old=(await B.load(arc,iso(t))).manifestDigest;
 const v=await F.runBounded(arc,{now:()=>t,runChild:async p=>{
  calls++;
  if(calls===1){
   require("node:fs").writeFileSync(p,JSON.stringify({status:"fresh_evaluated",manifestDigest:old,report:{rows:[{old:true}]}}));
   await capture(arc,T+Q,[observation("NHL",T+Q,"replacement",4.5)]);t=T+Q+5000;
  }else{
   const f=await B.load(arc,iso(t));
   require("node:fs").writeFileSync(p,JSON.stringify({status:"fresh_evaluated",manifestDigest:f.manifestDigest,report:{rows:[{current:true}]}}));
  }
 }});
 a.equal(calls,2);a.deepEqual(v.report.rows,[{current:true}]);a.equal(v.inputs[0].d.rows[0][COLUMNS.indexOf("line")],4.5);
});
test("same-score retention runs only inside remaining deadline; failure leaves genuine research available",async()=>{
 const arc=archive();await capture(arc,T,[observation("NBA",T)]);let t=T+5000,called=0;
 const v=await F.runBounded(arc,{now:()=>t,runChild:async p=>{
  const f=await B.load(arc,iso(t));require("node:fs").writeFileSync(p,JSON.stringify({status:"fresh_evaluated",manifestDigest:f.manifestDigest,report:{results:[],rows:[]}}));
 },runFitCapture:async(_p,opt)=>{called++;a.ok(opt.timeout<=20000);throw Error("fixture timeout");}});
 a.equal(called,1);a.equal(v.status,"fresh_evaluated");a.equal(v.inputs.length,1);a.equal(v.evidence.consensusFitCapture.status,"capture_timeout_or_unverified");
});
test("post-fit manifest supersession uses one remaining bounded retry and publishes only replacement",async()=>{
 const arc=archive(),start=T+Q-5000;await capture(arc,T,[observation("NBA",T)]);let t=start,children=0,fits=0;
 const old=(await B.load(arc,iso(t))).manifestDigest;
 const v=await F.runBounded(arc,{now:()=>t,runChild:async(p,opt)=>{
  children++;a.equal(opt.timeout,8*60000-(t-start));
  const f=await B.load(arc,iso(t));require("node:fs").writeFileSync(p,JSON.stringify({status:"fresh_evaluated",manifestDigest:f.manifestDigest,report:{rows:[{old:f.manifestDigest===old}]}}));
 },runFitCapture:async(_p,opt)=>{
  fits++;a.ok(opt.timeout<=20000);
  if(fits===1){await capture(arc,T+Q,[observation("NBA",T+Q,"new",3.5)]);t=T+Q+1000;}
  return {status:"archive_only_research_receipts",paidRequests:0,verified:fits};
 }});
 a.equal(children,2);a.equal(fits,2);a.equal(v.status,"fresh_evaluated");a.notEqual(v.manifestDigest,old);
 a.deepEqual(v.report.rows,[{old:false}]);a.equal(v.inputs[0].d.rows[0][COLUMNS.indexOf("line")],3.5);
 a.equal(v.evidence.consensusFitCapture.verified,2);
});
test("post-fit manifest supersession never retries without verified offers or sufficient time",async()=>{
 for(const scenario of ["empty","unverified","budget","protected"]){
  let t=scenario==="protected"?Date.parse("2026-12-21T13:48:00Z"):T,loads=0,children=0,fits=0;
  const initial={status:"manifest_verified",manifestDigest:"a".repeat(64),inputs:[{sport:"NBA"}]};
  const replacement={status:scenario==="unverified"?"manifest_missing":"manifest_verified",manifestDigest:"b".repeat(64),inputs:scenario==="empty"?[]:[{sport:"NBA"}]};
  const v=await F.runBounded({},{now:()=>t,timeout:scenario==="budget"?70000:8*60000,load:async()=>++loads<=2?initial:replacement,runChild:async p=>{
   children++;require("node:fs").writeFileSync(p,JSON.stringify({status:"fresh_evaluated",manifestDigest:initial.manifestDigest,report:{rows:[{old:true}]}}));
  },runFitCapture:async()=>{fits++;if(scenario==="budget")t+=11000;return {status:"archive_only_research_receipts",paidRequests:0};}});
  a.equal(children,1);a.equal(fits,1);a.equal(v.status,"snapshot_superseded");a.deepEqual(v.inputs,[]);a.equal(v.report,undefined);
  a.equal(v.evidence.discardedEvaluation.reason,{empty:"latest_no_verified_offers",unverified:"latest_manifest_unverified",budget:"retry_budget_exhausted",protected:"retry_protected_window"}[scenario]);
 }
});
test("post-fit manifest supersession cannot exceed the single serial retry",async()=>{
 let loads=0,children=0,fits=0;
 const v=await F.runBounded({},{now:()=>T,load:async()=>{
  const d=["a","a","b","b","c"][loads++];return {status:"manifest_verified",manifestDigest:d.repeat(64),inputs:[{sport:"NBA"}]};
 },runChild:async p=>{
  const d=++children===1?"a":"b";require("node:fs").writeFileSync(p,JSON.stringify({status:"fresh_evaluated",manifestDigest:d.repeat(64),report:{rows:[{old:true}]}}));
 },runFitCapture:async()=>{fits++;return {status:"archive_only_research_receipts",paidRequests:0};}});
 a.equal(children,2);a.equal(fits,2);a.equal(v.status,"snapshot_superseded");a.deepEqual(v.inputs,[]);a.equal(v.report,undefined);
 a.equal(v.evidence.discardedEvaluation.attempts,2);
});


test("fresh context diagnostic retains zero-score causes and only bounded aggregate inputs",async()=>{
 const arc=archive();await capture(arc,T,B.SPORTS.map(s=>observation(s,T)));
 const diagnostic={
  NBA:{status:"evaluated",scored:0,changed:0,states:{no_supported_current_condition:2,no_archived_baseline:1,secret_player:1,scored:-1},inputs:{knownEvents:3,providerClaims:0,publishedFiveClaims:0,rolePacketReceiptMissing:15,rolePacketReceiptLate:1,rolePacketArchiveReadFailed:-1,propLineLineupExpectedRows:145,propLineLineupAdmittedRows:0,propLineInjuryOfficialGameRows:108,propLineInjuryArchiveReadFailed:1,propLineLineupRowSportMismatch:1,propLineLineupRowStatusExcluded:2,propLineLineupRowKindExcluded:3,propLineLineupRowIdentityUnverified:4,propLineLineupRowNFLIdentityUnverified:5,propLineLineupRowObservationMismatch:6,propLineLineupRowReportClockUnverified:7,propLineLineupRowGameClockInvalid:8,propLineLineupRowReceiptCutoff:9,propLineLineupRowAsOfCutoff:10,propLineInjuryRowSportMismatch:1,propLineInjuryRowStatusExcluded:2,propLineInjuryRowKindExcluded:3,propLineInjuryRowIdentityUnverified:4,propLineInjuryRowNFLIdentityUnverified:5,propLineInjuryRowObservationMismatch:6,propLineInjuryRowReportClockUnverified:7,propLineInjuryRowGameClockInvalid:8,propLineInjuryRowReceiptCutoff:9,propLineInjuryRowAsOfCutoff:10,propLineInjuryRowScopeExcluded:2,dunkLineupAdmittedRows:4,dunkLineupReadFailed:0,propLineLineupRowScopeExcluded:3,propLineLineupRowPrivate:7,propLineInjuryReadFailed:-2,propLineUntrusted:"secret",secret:"private",goalieClaims:-5}},
  NHL:{status:"source_or_scoring_unavailable",failureStage:"position_history",inputs:{knownEvents:2,previewPackets:1,nhlHistorySlotsQueried:110,nhlHistoryPacketsVerified:3,nhlHistoryPacketDigestInvalid:1,nhlHistoryProjectedRows:36,nhlHistoryPrivate:"hidden",nhlGoalieReceiptVerified:1,nhlGoalieReceiptUtcDayOffset:1,nhlGoalieOfficialProofRows:2,nhlGoalieTargets:4,nhlGoalieConfirmedTargets:1,nhlGoalieNoPositiveTargets:2,nhlGoalieConflictTargets:1,nhlGoalieReceiptDigestInvalid:-1,nhlGoaliePrivate:"secret",nhlPpIdentityConflictIds:2,nhlPpEligibleGames:12,nhlPpVerifiedGames:3,nhlPpVerifiedRows:108,nhlPpReceiptMissing:5,nhlPpReceiptInvalidOrLate:1,nhlPpInvalidGames:3,nhlPpInvalidArchiveDigest:1,nhlPpInvalidSourceReparse:2,nhlPpGlobalReadHeld:0,nhlPpInvalidReceiptJson:-1,nhlPpUnknown:"secret"}},
  NFL:{status:"secret",failureStage:"private endpoint",states:{scored:Infinity},inputs:{knownEvents:"raw"}}
 };
 const v=await F.build(arc,{now:()=>T+5000,revision,evaluate:async(_a,x)=>({result:{status:"evaluated",sport:x.sport,platform:x.platform,sourceDigest:x.r.sha256,observedAt:x.r.observedAt,contextTrial:{lineupConditioned:diagnostic[x.sport]}},named:[]})});
 a.equal(v.status,"fresh_evaluated");a.equal(v.report.modelApproved,false);a.equal(v.report.calibrated,false);a.deepEqual(v.report.rows,[]);
 a.equal(v.evidence.NBA.lineupStatus,"evaluated");a.deepEqual(v.evidence.NBA.lineupStates,{no_supported_current_condition:2,no_archived_baseline:1});a.deepEqual(v.evidence.NBA.lineupInputs,{knownEvents:3,providerClaims:0,publishedFiveClaims:0,rolePacketReceiptMissing:15,rolePacketReceiptLate:1,propLineLineupExpectedRows:145,propLineLineupAdmittedRows:0,propLineInjuryOfficialGameRows:108,propLineInjuryArchiveReadFailed:1,propLineLineupRowSportMismatch:1,propLineLineupRowStatusExcluded:2,propLineLineupRowKindExcluded:3,propLineLineupRowIdentityUnverified:4,propLineLineupRowNFLIdentityUnverified:5,propLineLineupRowObservationMismatch:6,propLineLineupRowReportClockUnverified:7,propLineLineupRowGameClockInvalid:8,propLineLineupRowReceiptCutoff:9,propLineLineupRowAsOfCutoff:10,propLineInjuryRowSportMismatch:1,propLineInjuryRowStatusExcluded:2,propLineInjuryRowKindExcluded:3,propLineInjuryRowIdentityUnverified:4,propLineInjuryRowNFLIdentityUnverified:5,propLineInjuryRowObservationMismatch:6,propLineInjuryRowReportClockUnverified:7,propLineInjuryRowGameClockInvalid:8,propLineInjuryRowReceiptCutoff:9,propLineInjuryRowAsOfCutoff:10,propLineInjuryRowScopeExcluded:2,dunkLineupAdmittedRows:4,dunkLineupReadFailed:0});a.equal(v.evidence.NBA.lineupScored,0);
 a.equal(v.evidence.NHL.lineupStatus,"source_or_scoring_unavailable");a.equal(v.evidence.NHL.lineupFailureStage,"position_history");a.deepEqual(v.evidence.NHL.lineupInputs,{knownEvents:2,previewPackets:1,nhlHistorySlotsQueried:110,nhlHistoryPacketsVerified:3,nhlHistoryPacketDigestInvalid:1,nhlHistoryProjectedRows:36,nhlGoalieReceiptVerified:1,nhlGoalieReceiptUtcDayOffset:1,nhlGoalieOfficialProofRows:2,nhlGoalieTargets:4,nhlGoalieConfirmedTargets:1,nhlGoalieNoPositiveTargets:2,nhlGoalieConflictTargets:1,nhlPpIdentityConflictIds:2,nhlPpEligibleGames:12,nhlPpVerifiedGames:3,nhlPpVerifiedRows:108,nhlPpReceiptMissing:5,nhlPpReceiptInvalidOrLate:1,nhlPpInvalidGames:3,nhlPpInvalidArchiveDigest:1,nhlPpInvalidSourceReparse:2,nhlPpGlobalReadHeld:0});
 a.equal(v.evidence.NFL.lineupStatus,"not_available");a.equal(v.evidence.NFL.lineupFailureStage,null);a.deepEqual(v.evidence.NFL.lineupStates,{});a.deepEqual(v.evidence.NFL.lineupInputs,{});
});

function sportsbookSideFixture({tier="standard",sides=["Higher","Lower"],sideTiers,side}={}){
 const at=iso(T),prob={higher:.55,lower:.45,tie:0};
 return {platform:"PrizePicks",sport:"NHL",market:"powerPlayPoints",period:"full_game",tier,offerId:"p",eventId:"e",playerId:"1",line:.5,startAt:iso(T+4*3600000),
  sides,...(sideTiers?{sideTiers}:{}),...(side?{side}:{}),estimatedOutcomeMass:prob,offeredSideMass:{Higher:.55,Lower:.45},
  lineupConditionedShadow:{revision:require("../src/full-context-consensus-fit.cjs").KEY,status:"scored",knownThrough:at,baselineAsOf:at,researchOnly:true,approved:false,calibrated:false,probability:{higher:.6,lower:.4,tie:0},baseline:prob},
  archivedContextShadow:{revision:"independent_all_tier_context_archive_v1",knownThrough:at,probability:prob,history:{historyDigest:"b".repeat(64)}}};
}
async function sideLookup(rows,{positive=true}={}){
 const seen=[];
 const result=await F.attachSportsbook(archive(),"NHL",iso(T),rows,{
  read:async()=>[],forOffer:()=>({quotes:[]}),revisionFor:()=>"a".repeat(64),
  lookup:async()=>Object.assign(o=>{seen.push([o.tier,o.side]);return positive&&o.side==="Lower"?{platform:o.platform,sport:o.sport,market:o.market,tier:o.tier,side:o.side,status:"positive_heldout_research_fit",researchOnly:true,approved:false,calibrated:false,digest:"f".repeat(64)}:null;},{status:"prior_fit_document_verified"})
 });
 return {result,seen};
}
test("unsided two-sided offer gets independent exact side lookup and only its matching ranked side fit",async()=>{
 const row=sportsbookSideFixture(),{result,seen}=await sideLookup([row]);
 a.deepEqual(seen,[["standard","Higher"],["standard","Lower"]]);
 a.equal(result.sameScoreEligible,1);a.equal(result.sameScoreEligibleSides,2);a.equal(result.verifiedFit,1);a.equal(result.verifiedFitSides,1);
 a.equal(row.fullContextSportsbook.fit,null);
 const ranked=require("../scripts/independent-nhl-ranking-recovery-dec03.cjs").rankTier([row],"standard");
 a.equal(ranked.find(x=>x.side==="Higher").fullContextSportsbook.fit,null);
 a.equal(ranked.find(x=>x.side==="Lower").fullContextSportsbook.fit.side,"Lower");
 a.ok(ranked.every(x=>!Object.hasOwn(x.fullContextSportsbook,"fitByOfferedSide")&&x.calibrated===false));
});
test("split alternate Lower is eligible only for the exact tier and no other side",async()=>{
 const row=sportsbookSideFixture({tier:"goblin",sides:["Lower"],sideTiers:{Higher:"demon",Lower:"goblin"}});
 const {result,seen}=await sideLookup([row]);a.deepEqual(seen,[["goblin","Lower"]]);a.equal(result.sameScoreEligibleSides,1);
 const ranked=require("../scripts/independent-nhl-ranking-recovery-dec03.cjs").rankTier([row],"goblin");
 a.equal(ranked.length,1);a.equal(ranked[0].fullContextSportsbook.fit.tier,"goblin");
 const wrong=sportsbookSideFixture({tier:"goblin",sides:["Lower"],sideTiers:{Lower:"demon"}});
 const bad=await sideLookup([wrong]);a.equal(bad.result.sameScoreEligible,0);a.deepEqual(bad.seen,[]);
});
test("no positive independent fit and unverified score remain held on every ranked side",async()=>{
 const row=sportsbookSideFixture(),{result,seen}=await sideLookup([row],{positive:false});
 a.equal(seen.length,2);a.equal(result.verifiedFit,0);a.equal(result.fitReadStatus,"no_positive_exact_fit");
 const ranked=require("../scripts/independent-nhl-ranking-recovery-dec03.cjs").rankTier([row],"standard");
 a.ok(ranked.every(x=>x.fullContextSportsbook.fit===null&&x.fullContextSportsbook.approved===false));
 row.lineupConditionedShadow.knownThrough=iso(T-1000);
 const bad=await sideLookup([row]);a.equal(bad.result.sameScoreEligible,0);a.deepEqual(bad.seen,[]);
});


test("fresh sportsbook index reports receipt and exact-offer join outcomes without weakening fit",async()=>{
 const c=require("../src/propline-consensus.cjs"),o={...sportsbookSideFixture(),team:"SEA",playerId:"1"};
 const quotes=["draftkings","fanduel"].map(book=>({...o,book,higherDecimal:1.9,lowerDecimal:1.9,digest:"a".repeat(64),sourceUpdatedAt:iso(T-1000),retainedAt:iso(T)}));
 const offers=[o,{...o,line:1.5},{...o,playerId:"unknown"}];
 const s=await F.attachSportsbook(archive(),"NHL",iso(T),offers,{
  read:async(_a,_s,_at,{count})=>{count("slot_missing");count("packet_verified");count("rows_retained");count("raw_player_label");return quotes;},
  prepare:c.prepareOfferLookup,forOffer:c.forOffer,revisionFor:()=>null,lookup:()=>{throw Error("no fit");}
 });
 a.equal(s.matched,1);a.equal(s.verifiedFit,0);a.equal(o.fullContextSportsbook.fit,null);
 a.deepEqual(s.quoteDiagnostics,{sourceRows:2,offers:3,receipt:{slot_missing:1,packet_verified:1,rows_retained:1},join:{matched:1,line_unmatched:1,player_team_unmatched:1},byPlatformTierMarket:{"PrizePicks.standard.powerPlayPoints":{offers:3,matched:1,line_unmatched:1,player_team_unmatched:1}}});
 const bad=await F.attachSportsbook(archive(),"NHL",iso(T),[o],{read:async(_a,_s,_at,{count})=>{count("raw_digest_invalid");throw Error("private");},prepare:c.prepareOfferLookup,forOffer:c.forOffer});
 a.equal(bad.status,"source_unavailable");a.deepEqual(bad.quoteDiagnostics.receipt,{raw_digest_invalid:1,read_failed:1});a.equal(bad.matched,0);
 a.ok(!JSON.stringify(bad).includes("private"));
});


test("discarded evaluation retains bounded counts for source diagnosis, never offers or probability",async()=>{
 const arc=archive();await capture(arc,T,[observation("NHL",T)]);let t=T+5000;
 const v=await F.build(arc,{now:()=>t,revision,evaluate:async(_a,x)=>{
  await capture(arc,T+Q,[observation("NHL",T+Q,"p",4.5)]);t=T+Q+5000;
  return {result:{status:"evaluated",sourceDigest:x.r.sha256,observedAt:x.r.observedAt,platform:x.platform,sport:x.sport,contextTrial:{eligible:41,lineupConditioned:{scored:3,states:{scored:3,private_player:1},inputs:{nhlPpVerifiedGames:2,nhlPpVerifiedRows:72,nhlGoalieReceiptVerified:1,nhlGoalieConflictTargets:2,propLineLineupRowNFLIdentityUnverified:7,propLineInjuryRowGameClockInvalid:2,propLineInjuryRowReceiptCutoff:1000001,propLineLineupRowStatusExcluded:-1,propLineInjuryRowPrivate:8,private_name:4,nhlPpInvalidGames:-1}},sportsbook:{matched:5,verifiedFit:0}}},named:[{private_name:"secret",probability:0.9}]};
 }});
 a.equal(v.status,"snapshot_superseded");a.equal(v.report,undefined);a.deepEqual(v.inputs,[]);
 a.equal(v.evidence.discardedEvaluation.reason,"child_manifest_superseded");
 a.deepEqual(v.evidence.discardedEvaluation.bySport.NHL.lineupInputs,{nhlPpVerifiedGames:2,nhlPpVerifiedRows:72,nhlGoalieReceiptVerified:1,nhlGoalieConflictTargets:2,propLineLineupRowNFLIdentityUnverified:7,propLineInjuryRowGameClockInvalid:2});
 a.deepEqual(v.evidence.discardedEvaluation.bySport.NHL.lineupStates,{scored:3});
 a.equal(v.evidence.discardedEvaluation.bySport.NHL.lookups,41);
 a.ok(!JSON.stringify(v.evidence).includes("private"));a.ok(!JSON.stringify(v.evidence).includes("probability"));
});
test("protected-window retry hold retains only sanitized discarded source counts",async()=>{
 const t=Date.parse("2026-12-26T13:44:00Z");let calls=0,loads=0;
 const v=await F.runBounded({}, {now:()=>t,load:async()=>({status:"manifest_verified",manifestDigest:(++loads===1?"a":"b").repeat(64),inputs:[{sport:"NBA"}]}),runChild:async p=>{
  calls++;require("node:fs").writeFileSync(p,JSON.stringify({status:"snapshot_superseded",manifestDigest:"a".repeat(64),stats:{NBA:"evaluated"},evidence:{discardedEvaluation:{reason:"child_manifest_superseded",bySport:{NBA:{lookups:108,lineupScored:7,verifiedFits:0,lineupInputs:{nbaStarterRows:23,propLineLineupRowObservationMismatch:4,propLineInjuryRowScopeExcluded:2,dunkLineupReadFailed:1,propLineInjuryRowPrivate:2,private:1},private_name:"secret"},SECRET:{lookups:99}}}}}));
 }});
 a.equal(calls,1);a.equal(v.status,"snapshot_superseded");a.deepEqual(v.inputs,[]);a.equal(v.report,undefined);
 a.equal(v.evidence.discardedEvaluation.reason,"retry_protected_window");a.equal(v.evidence.discardedEvaluation.attempts,1);
 a.deepEqual(v.evidence.discardedEvaluation.bySport,{NBA:{lookups:108,lineupScored:7,verifiedFits:0,lineupInputs:{nbaStarterRows:23,propLineLineupRowObservationMismatch:4,propLineInjuryRowScopeExcluded:2,dunkLineupReadFailed:1},lineupStates:{},lineupFactorScores:{}}});
});
