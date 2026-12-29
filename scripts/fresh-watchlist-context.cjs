"use strict";
// Use the same source and existing all-tier evaluator, then attach genuine
// newer lineup/workload and sportsbook inputs. Never promote or calibrate a
// research score. Raw source/packet stays in restricted R2.
const B=require("./fresh-watchlist-board.cjs"),dt=Date.parse,AGE=30*60000;
const validDigest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const mass=x=>!!x&&["higher","lower","tie"].every(k=>Number.isFinite(x[k])&&x[k]>=0&&x[k]<=1)&&Math.abs(x.higher+x.lower+x.tie-1)<1e-8;
function exactLineupScore(o,at){
 const x=o.lineupConditionedShadow,c=o.archivedContextShadow;
 return x?.revision===require("../src/full-context-consensus-fit.cjs").KEY&&x.status==="scored"&&x.knownThrough===at&&x.baselineAsOf===at&&
  x.researchOnly===true&&x.approved===false&&x.calibrated===false&&mass(x.probability)&&mass(x.baseline)&&mass(c?.probability)&&
  ["higher","lower","tie"].every(k=>Math.abs(x.baseline[k]-c.probability[k])<1e-8)&&
  c.revision==="independent_all_tier_context_archive_v1"&&c.knownThrough===at&&validDigest(c.history?.historyDigest)&&
  ["standard","goblin"].includes(o.tier)&&["Higher","Lower"].includes(o.side)&&Array.isArray(o.sides)&&o.sides.includes(o.side)&&
  (!o.sideTiers||o.sideTiers[o.side]===o.tier)&&o.period==="full_game";
}
const QUOTE_RECEIPT=["slot_missing","slot_retained","receipt_contract_invalid","receipt_clock_invalid","receipt_after_cutoff","receipt_stale","packet_digest_invalid","packet_contract_invalid","raw_digest_invalid","packet_verified","row_sport_book_market","row_identity_unverified","row_two_sided_price_unverified","row_source_clock_invalid","row_quote_stale","row_pregame_clock_unverified","rows_retained","read_failed"];
const QUOTE_JOIN=["offer_contract","source_no_sport_rows","event_unmatched","player_team_unmatched","market_unmatched","line_unmatched","clock_or_receipt_unverified","insufficient_distinct_books","duplicate_book","matched"];
const inc=(v,k)=>{v[k]=(v[k]??0)+1;};
async function attachSportsbook(a,sport,at,offers,{read,forOffer,prepare,revisionFor,lookup}={}){
 const quoteDiagnostics={sourceRows:0,offers:offers.length,receipt:{},join:{},byPlatformTierMarket:{}};
 const count=k=>{if(QUOTE_RECEIPT.includes(k))inc(quoteDiagnostics.receipt,k);};
 let rows;
 try{rows=await read(a,sport,at,{count});}
 catch{count("read_failed");return {status:"source_unavailable",matched:0,verifiedFit:0,quoteDiagnostics,paidRequests:0};}
 quoteDiagnostics.sourceRows=rows.length;
 const match=prepare?prepare(rows):(o,t)=>forOffer(rows,o,t),matched=[];
 const markets=Object.values(require("../src/propline-consensus.cjs").MARKET[sport]??{});
 for(const o of offers){
  // Offer rows, not expanded offered sides. Only fixed platform/tier/market
  // labels can be used as public count group keys.
  const group=[["PrizePicks","Underdog"].includes(o.platform)?o.platform:"other",["standard","goblin","demon","native_variant"].includes(o.tier)?o.tier:"other",markets.includes(o.market)?o.market:"other"].join(".");
  const g=quoteDiagnostics.byPlatformTierMarket[group]??={offers:0};inc(g,"offers");
  const q=match(o,at,k=>{if(QUOTE_JOIN.includes(k)){inc(quoteDiagnostics.join,k);inc(g,k);}});if(!q)continue;
  o.fullContextSportsbook={kind:"exact_line_two_sided_sportsbook_consensus_v1",sport:o.sport,market:o.market,eventId:o.eventId,
   playerId:o.playerId,line:o.line,startAt:o.startAt,knownThrough:at,quotes:q.quotes,fit:null,
   fitStatus:"independent_same_score_market_tier_fit_required",researchOnly:true,approved:false,calibrated:false};
  matched.push(o);
 }
 // Intake rows have not had rankTier expand the individual offered side yet.
 // Check the unchanged exact-score contract on each genuine offered side.
 const scored=matched.flatMap(o=>{
  const sides=Array.isArray(o.sides)&&new Set(o.sides).size===o.sides.length?o.sides:[];
  return sides.filter(side=>(o.side===undefined||o.side===side)&&exactLineupScore({...o,side},at)).map(side=>({o,side}));
 });
 const scoredOffers=new Set(scored.map(({o})=>o)),fittedOffers=new Set();
 let verifiedFitSides=0,fitReadStatus="no_matching_lineup_score";
 if(scored.length){
  // Only the checkout which produced the same lineup-conditioned score may
  // consume an earlier immutable fit. Unavailable proof does not suppress
  // independently permitted incomplete-context research.
  const scoreRevision=await Promise.resolve().then(revisionFor).catch(()=>null);
  if(validDigest(scoreRevision)){
   let timer;
   const noFit=status=>Object.assign(()=>null,{status});
   const fitted=await Promise.race([Promise.resolve().then(()=>lookup(a,scoreRevision,at)).catch(()=>noFit("fit_archive_unverified")),
    new Promise(resolve=>{timer=setTimeout(()=>resolve(noFit("fit_read_budget")),5000);})]).finally(()=>clearTimeout(timer));
   fitReadStatus=fitted.status==="prior_fit_document_verified"?"no_positive_exact_fit":(fitted.status??"fit_archive_unverified");
   for(const {o,side} of scored){
    const fit=fitted({...o,side});if(!fit)continue;
    // Keep interim fits side-bound until ranking. Never place a side-specific
    // fit on the shared unsided offer or activate an unvalidated weight.
    if(fit.side!==side||fit.tier!==o.tier||fit.platform!==o.platform||fit.sport!==o.sport||fit.market!==o.market)continue;
    if(o.side===side){
     o.fullContextSportsbook.fit=fit;o.fullContextSportsbook.fitStatus="verified_positive_exact_same_score_fit";
    }else (o.fullContextSportsbook.fitByOfferedSide??={})[side]=fit;
    fittedOffers.add(o);verifiedFitSides++;
   }
   if(verifiedFitSides)fitReadStatus="verified_positive_exact_fit";
  }else fitReadStatus="score_checkout_unverified";
 }
 return {source:"PropLine",matched:matched.length,sameScoreEligible:scoredOffers.size,sameScoreEligibleSides:scored.length,verifiedFit:fittedOffers.size,verifiedFitSides,fitReadStatus,quoteDiagnostics,paidRequests:0};
}
// Bounded, counts-only diagnostics. No source/player IDs, raw errors or scores
// are added here; zero admitted inputs does not prove provider unavailability.
const LINEUP_STATES=["no_supported_current_condition","no_archived_baseline","insufficient_workload_history","insufficient_power_play_workload_history","withheld_player_availability","invalid_conditioned_distribution","scored","no_source_reader"];
// Match the finite row-rejection vocabulary of role-propline-archive-reader.
// These counts explain admission failures without altering any row predicate.
const PROPLINE_ROW_REASONS=["SportMismatch","StatusExcluded","KindExcluded","IdentityUnverified","NFLIdentityUnverified","ObservationMismatch","ReportClockUnverified","GameClockInvalid","ReceiptCutoff","AsOfCutoff"];
const PROPLINE_ROW_INPUTS=["Lineup","Injury"].flatMap(lane=>PROPLINE_ROW_REASONS.map(reason=>"propLine"+lane+"Row"+reason));
const LINEUP_INPUTS=["knownEvents","rolePacketRows","rolePacketInvalidScope","rolePacketArchiveReadFailed","rolePacketReceiptMissing","rolePacketReceiptInvalid","rolePacketReceiptClockInvalid","rolePacketReceiptLate","rolePacketPayloadMissing","rolePacketDigestInvalid","rolePacketPayloadInvalid","rolePacketBindingInvalid","rolePacketVerified", "previewPackets","nflRoleClaims","providerClaims","publishedFiveClaims","goalieClaims","nhlGoalieReceiptMissing","nhlGoalieReceiptInvalid","nhlGoalieReceiptAfterCutoff","nhlGoalieReceiptVerified","nhlGoalieReceiptUtcDayOffset","nhlGoalieReceiptReadHeld","nhlGoalieReceiptJsonInvalid","nhlGoalieReceiptDigestInvalid","nhlGoaliePacketJsonInvalid","nhlGoalieStartRows","nhlGoalieOfficialProofRows","nhlGoalieTargets","nhlGoalieConfirmedTargets","nhlGoalieNoPositiveTargets","nhlGoalieConflictTargets","nhlGoalieInvalidTargets","nhlGoalieHistoryRows","nbaHistoricalRoles","nbaStarterTeamsQueried","nbaStarterTeamsVerified","nbaStarterTeamsMissing","nbaStarterTeamsInvalid","nbaStarterTeamsReadFailed","nbaStarterRows","nhlHistoricalRoles","nhlHistorySkippedNoCurrentPreview","nhlHistoryGlobalReadHeld","nhlHistorySlotsQueried","nhlHistoryReceiptMissing","nhlHistoryReceiptInvalid","nhlHistoryReceiptFuture","nhlHistoryArchiveReadFailed","nhlHistoryPacketMissing","nhlHistoryPacketDigestInvalid","nhlHistoryPacketInvalid","nhlHistoryPacketClockInvalid","nhlHistoryPacketsVerified","nhlHistoryProjectedRows","nhlCurrentPreviewReadFailed","nhlPpIdentityConflictIds","nhlPpEligibleGames","nhlPpVerifiedGames","nhlPpVerifiedRows","nhlPpReceiptMissing","nhlPpReceiptInvalidOrLate","nhlPpInvalidGames","nhlPpGlobalReadHeld","nhlPpInvalidReceiptJson","nhlPpInvalidArchiveDigest","nhlPpInvalidArchiveJson","nhlPpInvalidArchiveContract","nhlPpInvalidSourceDigest","nhlPpInvalidSourceBytes","nhlPpInvalidSourceJson","nhlPpInvalidSourceReparse","nhlPpInvalidRosterReadback","nhlPpInvalidGameOther","nflSnapPacketPresent","propLineLineupReceiptMissing","propLineLineupReceiptInvalid","propLineLineupReceiptLate","propLineLineupReceiptStale","propLineLineupReceiptVerified","propLineLineupPacketDigestInvalid","propLineLineupPacketInvalid","propLineLineupPacketContractInvalid","propLineLineupRawDigestInvalid","propLineLineupArchiveReadFailed","propLineLineupReadFailed","propLineLineupSourceRows","propLineLineupAdmittedRows","propLineInjuryReceiptMissing","propLineInjuryReceiptInvalid","propLineInjuryReceiptLate","propLineInjuryReceiptStale","propLineInjuryReceiptVerified","propLineInjuryPacketDigestInvalid","propLineInjuryPacketInvalid","propLineInjuryPacketContractInvalid","propLineInjuryRawDigestInvalid","propLineInjuryArchiveReadFailed","propLineInjuryReadFailed","propLineInjurySourceRows","propLineInjuryAdmittedRows","propLineLineupExpectedRows","propLineLineupConfirmedRows","propLineLineupExplicitPregameRosterRows","propLineInjuryOfficialGameRows","propLineCombinedWithheld",...PROPLINE_ROW_INPUTS,"propLineInjuryRowScopeExcluded","dunkLineupAdmittedRows","dunkLineupReadFailed"];
const LINEUP_STAGES=["archived_context_prepare","archive_inputs","position_history","identity_bind","nfl_history","conditioned_scoring"];
const aggregateCounts=(v,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(v??{},k)&&Number.isSafeInteger(v[k])&&v[k]>=0&&v[k]<=1000000).map(k=>[k,v[k]]));
function lineupDiagnostics(c){
 const status=["evaluated","source_or_scoring_unavailable","no_eligible_offers"].includes(c?.status)?c.status:"not_available";
 return {lineupStatus:status,lineupFailureStage:status==="source_or_scoring_unavailable"&&LINEUP_STAGES.includes(c.failureStage)?c.failureStage:null,
  lineupStates:aggregateCounts(c?.states,LINEUP_STATES),lineupInputs:aggregateCounts(c?.inputs,LINEUP_INPUTS)};
}
// A superseded evaluation may inform acquisition diagnostics, but never an
// admitted forecast, consensus fit, or offer. Re-allowlist counts when the
// worker result crosses the child/parent boundary. No IDs, masses or names.
function discardedEvidence(evidence,reason,attempts=1){
 const from=evidence?.discardedEvaluation?.bySport??evidence??{},bySport={};
 for(const sport of B.SPORTS){
  const x=from[sport];if(!x||typeof x!=="object")continue;
  const counts=aggregateCounts(x,["namedRows","lookups","lineupScored","lineupChanged","sportsbookMatched","sportsbookSameScoreEligible","sportsbookSameScoreEligibleSides","verifiedFits","verifiedFitSides"]);
  const q=x.sportsbookQuoteDiagnostics;
  bySport[sport]={...counts,lineupInputs:aggregateCounts(x.lineupInputs,LINEUP_INPUTS),lineupStates:aggregateCounts(x.lineupStates,LINEUP_STATES),
   lineupFactorScores:aggregateCounts(x.lineupFactorScores,["injuryScores","positionRoleScores","lineUnitScores","goalieRoleScores","nflSnapScores","qbScores","opponentScores","jointScores"]),
   ...(["evaluated","source_or_scoring_unavailable","no_eligible_offers","not_available"].includes(x.lineupStatus)?{lineupStatus:x.lineupStatus}:{}),
   ...(LINEUP_STAGES.includes(x.lineupFailureStage)?{lineupFailureStage:x.lineupFailureStage}:{}),
   ...(q&&typeof q==="object"?{sportsbookQuoteDiagnostics:{...aggregateCounts(q,["sourceRows","offers"]),receipt:aggregateCounts(q.receipt,QUOTE_RECEIPT),join:aggregateCounts(q.join,QUOTE_JOIN)}}:{})};
 }
 return {discardedEvaluation:{reason,attempts,bySport}};
}
const rowCount=v=>Array.isArray(v)?v.length:0;
async function contextTrial(a,board,offers,events,hist,{revisionFor=()=>null}={}){
 const all=require("./archived-all-tier-context.cjs");
 let prepared=null,participation=null;
 const proofs=new Map();
 const stats=await all.attach(a,board,offers,events,hist,{prepareContext:async(...args)=>{
  prepared=await all.prepare(...args);
  if(board.sport==="NFL"){
   // Existing restricted/first-Git source readers only. Never query providers.
   const reader=require("./nfl-watchlist-context-receipts.cjs"),bridge=require("../src/fresh-nfl-positive-evidence.cjs");
   const inputs=await reader.load(a,board).catch(()=>null),prior=prepared.availability;
   if(inputs){
    participation={bridge,inputs};
    const key=o=>JSON.stringify([o.eventId,o.playerId,o.team,o.opponent,o.startAt]);
    participation.key=key;
    prepared.availability=o=>{
     const k=key(o);if(!proofs.has(k)){
      const injury=reader.exactInjury(o,inputs.statuses,board.observedAt);
      proofs.set(k,bridge.status(o,board.observedAt,inputs,prior(o),injury));
     }
     return proofs.get(k);
    };
   }
  }
  return prepared;
 }});
 if(!offers.length){stats.lineupConditioned={status:"no_eligible_offers"};return stats;}
 if(!prepared){stats.lineupConditioned={status:"source_or_scoring_unavailable",failureStage:"archived_context_prepare"};return stats;}
 const at=board.observedAt,sport=board.sport,known=events.filter(e=>e.sport===sport&&dt(e.observedAt)<=dt(at));
 let stage="archive_inputs";
 const inputs={knownEvents:known.length};
 try{
  const A=require("./lineup-conditioned-receipts.cjs"),P=require("./lineup-position-history.cjs"),V=require("./collect-independent-nhl-preview.cjs");
  const [rp,pv,roleEvidence]=await Promise.all([
   sport==="NFL"?null:require("./morning-court-ice-role-shadow.cjs").readPacket(a,sport,at,{diagnostics:inputs}).catch(()=>null),
   sport==="NHL"?V.read(a,at).catch(()=>{inputs.nhlCurrentPreviewReadFailed=1;return [];}):[],
   sport==="NFL"?require("./collect-nfl-lineup-role-evidence.cjs").read(a,at).catch(()=>({claims:[]})):{claims:[]}
  ]);
  Object.assign(inputs,{rolePacketRows:rowCount(rp?.rows),previewPackets:rowCount(pv),nflRoleClaims:rowCount(roleEvidence?.claims)});
  stage="position_history";
  const position=await P.prepare(a,sport,at,rp,known,{includeNhlHistory:pv.length>0,diagnostics:inputs});
  Object.assign(inputs,{providerClaims:rowCount(position.providerClaims),publishedFiveClaims:rowCount(position.publishedFive),
   goalieClaims:rowCount(position.goalieClaims),nbaHistoricalRoles:rowCount(position.nbaHistoryRoles),nhlHistoricalRoles:rowCount(position.nhlHistoryRoles),
   nflSnapPacketPresent:position.nflSnapPacket?1:0});
  stage="identity_bind";
  const lineupClaims=A.bind({board,events:known,statusFn:prepared.availability,previewPackets:pv,previewLookup:V.lookup,roleEvidence,
   publishedFive:position.publishedFive??[],goalieClaims:position.goalieClaims??[],providerClaims:position.providerClaims??[]});
  stage="nfl_history";
  const {ROOT,readDocs}=require("./build-current-prop-nfl-rush-context.cjs"),year=Number(board.date.slice(0,4));
  const nflDocs=sport==="NFL"?readDocs(ROOT,[year-1,year],{notAfter:at,allowMissing:true}):[];
  stage="conditioned_scoring";
  stats.lineupConditioned={...A.attach(board,offers,prepared.history??hist,{...position,lineupClaims,qbRows:roleEvidence?.history?.doc?.rows??[],nflDocs}),status:"evaluated",inputs:aggregateCounts(inputs,LINEUP_INPUTS)};
  if(sport==="NBA")try{
   // Independent expected-role research only; no change to existing score,
   // full-context flags, claim admission, or same-score fit observations.
   stats.lineupProjectionResearch=require("../src/nba-expected-starter-research.cjs").audit({board,offers,events:known,history:prepared.history??hist,historyRoles:position.nbaHistoryRoles,projectedRows:position.nbaProjectedRows,claimsFor:lineupClaims});
  }catch{stats.lineupProjectionResearch={status:"projection_research_unavailable",researchOnly:true,approved:false};}
 }catch{stats.lineupConditioned={status:"source_or_scoring_unavailable",failureStage:stage,inputs:aggregateCounts(inputs,LINEUP_INPUTS)};}
 if(sport==="NFL"){
  const counts={status:participation?"existing_archive_readback":"source_unavailable",rosters:participation?.inputs.rosters?.length??0,sourceCoverage:participation?.inputs.source??{},
   exactPositive:0,positiveBoundToScore:0,adverse:0,conflicting:0,unknown:0};
  for(const o of offers){
   const q=participation?proofs.get(participation.key(o)):null;
   if(q?.positiveParticipationVerified===true){
    counts.exactPositive++;
    if(participation.bridge.attach(o,q,at))counts.positiveBoundToScore++;
   }else if(q?.status==="conflict")counts.conflicting++;
   else if(["out","doubtful","questionable","inactive"].includes(q?.status))counts.adverse++;
   else counts.unknown++;
  }
  stats.nflParticipation=counts;
 }
 try{
  stats.sportsbook=await attachSportsbook(a,sport,at,offers,{read:require("./read-propline-consensus.cjs").read,
   forOffer:require("../src/propline-consensus.cjs").forOffer,prepare:require("../src/propline-consensus.cjs").prepareOfferLookup,revisionFor,lookup:require("./full-context-consensus-fit-archive.cjs").fitLookup});
 }catch{stats.sportsbook={status:"source_unavailable",matched:0,verifiedFit:0,paidRequests:0};}
 return stats;
}
async function build(a,{now=Date.now,revision=process.env.GITHUB_SHA,load=B.load,evaluate=null,budgetMs=9*60000}={}){
 const started=now(),fresh=await load(a,new Date(started).toISOString());
 if(fresh.status!=="manifest_verified")return {status:fresh.status,inputs:[],stats:fresh.states};
 if(!/^[a-f0-9]{40}$/.test(revision??""))throw Error("fresh_model_revision");
 evaluate??=require("./multisport-board-model-intake.cjs").evaluate;
 let scoreIdentity;
 const revisionFor=()=>{
  if(scoreIdentity!==undefined)return scoreIdentity;
  try{
   const v=require("../src/full-context-score-revision.cjs").scoreRevision(require("node:path").resolve(__dirname,".."));
   return scoreIdentity=v.checkout===revision?v.scoreRevision:null;
  }catch{return scoreIdentity=null;}
 };
 const results=[],rows=[],states={...fresh.states},evidence={};
 const inputs=fresh.inputs;
 for(const x of inputs){
  if(now()-started>=budgetMs||now()-dt(x.r.observedAt)>=AGE){states[x.sport]="scoring_deadline";continue;}
  try{
   const z=await evaluate(a,x,new Date(now()).toISOString(),revision,{contextTrial:(...args)=>contextTrial(...args,{revisionFor})});
   if(now()-dt(x.r.observedAt)>=AGE){states[x.sport]="scoring_expired";continue;}
   if(z.result?.status!=="evaluated"||z.result.sourceDigest!==x.r.sha256||z.result.observedAt!==x.r.observedAt||z.result.platform!==x.platform||z.result.sport!==x.sport||!Array.isArray(z.named))throw Error("fresh_result_contract");
   results.push(z.result);rows.push(...z.named);states[x.sport]="evaluated";
   const c=z.result.contextTrial??{};
   evidence[x.sport]={namedRows:z.named.length,lookups:c.eligible??0,lineupScored:c.lineupConditioned?.scored??0,
    lineupChanged:c.lineupConditioned?.changed??0,lineupMaxDelta:c.lineupConditioned?.maxDelta??0,...lineupDiagnostics(c.lineupConditioned),
    sportsbookMatched:c.sportsbook?.matched??0,sportsbookSameScoreEligible:c.sportsbook?.sameScoreEligible??0,sportsbookSameScoreEligibleSides:c.sportsbook?.sameScoreEligibleSides??0,verifiedFits:c.sportsbook?.verifiedFit??0,verifiedFitSides:c.sportsbook?.verifiedFitSides??0,
    lineupFactorScores:aggregateCounts(c.lineupConditioned,["injuryScores","positionRoleScores","lineUnitScores","goalieRoleScores","nflSnapScores","qbScores","opponentScores","jointScores"]),...(c.lineupProjectionResearch?{lineupProjectionResearch:require("../src/nba-expected-starter-research.cjs").diagnostics(c.lineupProjectionResearch)}:{}),
    sportsbookFitReadStatus:c.sportsbook?.fitReadStatus??"not_available",...(c.sportsbook?.quoteDiagnostics?{sportsbookQuoteDiagnostics:c.sportsbook.quoteDiagnostics}:{}),...(c.nflParticipation?{nflParticipation:c.nflParticipation}:{})};
  }catch{states[x.sport]="model_or_archive_unverified";}
 }
 // Do not allow a superseded snapshot to post, even if within 30 minutes.
 const latest=await load(a,new Date(now()).toISOString());
 if(latest.status!=="manifest_verified"||latest.manifestDigest!==fresh.manifestDigest){
  return {status:"snapshot_superseded",manifestDigest:fresh.manifestDigest,inputs:[],stats:states,evidence:discardedEvidence(evidence,"child_manifest_superseded")};
 }
 const report={kind:"public_multisport_board_model_research_v1",generatedAt:new Date(now()).toISOString(),revision,results,rows,
  ownerApprovedDerivedPartnerPublication:true,researchOnly:true,modelApproved:false,calibrated:false,rawRowsPublished:0,paidRequests:0,movement:[]};
 return {status:"fresh_evaluated",manifestDigest:fresh.manifestDigest,inputs,report,stats:states,evidence};
}
// Isolate expensive historical scoring from ordinary Discord notices. A
// timeout never turns missing context into eligibility or kills alerts.
const localMinute=t=>{const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(t)).map(x=>[x.type,x.value]));return Number(p.hour)*60+Number(p.minute);};
const protectedAt=t=>{const m=localMinute(t);return m>=350&&m<=460||m>=530&&m<=640;};
async function runBounded(a,{now=Date.now,load=B.load,runChild=null,runFitCapture=null,timeout=8*60000}={}){
 const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
 if(!Number.isFinite(timeout)||timeout<=0||timeout>8*60000)throw Error("fresh_context_budget");
 const deadline=now()+timeout;
 const initial=await load(a,new Date(now()).toISOString());
 if(initial.status!=="manifest_verified")return {status:initial.status,inputs:[],stats:initial.states};
 if(!initial.inputs.length)return {status:"fresh_no_verified_offers",inputs:[],stats:initial.states};
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"pn-watchlist-"));
 const superseded=(stats,evidence,reason,attempts)=>({status:"snapshot_superseded",inputs:[],stats,evidence:discardedEvidence(evidence,reason,attempts)});
 try{
  // The optional receipt writer is an isolated read/archive-only child. It
  // never delays the primary path past its original eight-minute deadline.
  // Test-injected scoring cannot implicitly enable a real archive writer.
  const exec=require("node:util").promisify(require("node:child_process").execFile);
  if(runChild===null)runFitCapture??=(p,{timeout})=>exec(process.execPath,[__filename,"--retain-fit",p],{timeout,killSignal:"SIGKILL",maxBuffer:64*1024}).then(x=>JSON.parse(x.stdout));
  runChild??=(p,{timeout})=>require("node:util").promisify(require("node:child_process").execFile)(process.execPath,[__filename,p],{timeout,killSignal:"SIGKILL",maxBuffer:1024*1024});
  for(let attempt=0;attempt<2;attempt++){
   const remaining=deadline-now(),out=path.join(dir,"context-"+attempt+".json");
   if(remaining<=0)return {status:"scoring_timeout_or_unverified",inputs:[],stats:initial.states};
   await runChild(out,{timeout:remaining});
   const z=JSON.parse(fs.readFileSync(out,"utf8"));
   if(now()>=deadline)return {status:"scoring_timeout_or_unverified",inputs:[],stats:initial.states};
   if(!["fresh_evaluated","snapshot_superseded"].includes(z.status))return {...z,inputs:[]};
   if(!/^[a-f0-9]{64}$/.test(z.manifestDigest??""))return superseded(z.stats,z.evidence,"invalid_child_manifest",attempt+1);
   let latest=await load(a,new Date(now()).toISOString());
   if(z.status==="fresh_evaluated"&&latest.status==="manifest_verified"&&latest.manifestDigest===z.manifestDigest){
    let fitCapture={status:"not_attempted",paidRequests:0};
    // Preserve original research delivery even when a fit-archive write is
    // missing, slow, rejected, or out of time. Never extend the deadline.
    const remaining=Math.min(20000,deadline-now()-5000);
    if(runFitCapture&&remaining>=5000&&!protectedAt(now())&&!protectedAt(now()+remaining)){
     try{
      const result=await runFitCapture(out,{timeout:remaining});
      if(result?.paidRequests===0&&typeof result.status==="string")fitCapture=result;
      else fitCapture={status:"capture_unverified",paidRequests:0};
     }catch{fitCapture={status:"capture_timeout_or_unverified",paidRequests:0};}
     latest=await load(a,new Date(now()).toISOString());
    }
    // Retention cannot authorize an old board. If it became superseded,
    // use the same single serial retry and original deadline as other
    // supersessions rather than discarding a usable replacement outright.
    if(latest.status==="manifest_verified"&&latest.manifestDigest===z.manifestDigest)
     return {...z,inputs:latest.inputs,evidence:{...z.evidence,consensusFitCapture:fitCapture}};
   }
   // At most one serial recheck, on a different genuinely verified board.
   // No extra source call or new workflow; same total deadline and all
   // current-board checks apply. Do not start new work that could enter a
   // protected capture window, or fall back to a superseded score.
   const reason=attempt?"retry_exhausted":latest.status!=="manifest_verified"?"latest_manifest_unverified":!latest.inputs.length?"latest_no_verified_offers":
     latest.manifestDigest===z.manifestDigest?"unchanged_manifest":deadline-now()<60000?"retry_budget_exhausted":
     protectedAt(now())||protectedAt(deadline)?"retry_protected_window":null;
   if(reason)return superseded(z.stats,z.evidence,reason,attempt+1);
  }
  return superseded(initial.states,null,"retry_exhausted",2);
 }catch{return {status:"scoring_timeout_or_unverified",inputs:[],stats:initial.states};}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
}
if(require.main===module){
 const fs=require("node:fs"),f=process.argv[2];
 const a=require("./morning-board-identity-join.cjs").archiveFrom(process.env);
 if(f==="--retain-fit"){
  const run=async()=>{
   const fresh=JSON.parse(fs.readFileSync(process.argv[3],"utf8"));
   const {scoreRevision,scoreModelRevision,checkout,sourceFiles}=require("../src/full-context-score-revision.cjs").scoreRevision(require("node:path").resolve(__dirname,".."));
   if(checkout!==fresh.report?.revision)return {status:"score_checkout_unverified",paidRequests:0};
   const result=await require("./full-context-consensus-fit-archive.cjs").retain(a,fresh,{load:B.load,protectedWindow:protectedAt,scoreRevision,scoreModelRevision});
   return {...result,sourceFiles,paidRequests:0};
  };
  run().then(x=>console.log(JSON.stringify(x))).catch(()=>{console.log(JSON.stringify({status:"capture_unverified",paidRequests:0}));});
 }else build(a).then(({inputs,...result})=>fs.writeFileSync(f,JSON.stringify(result),{mode:0o600,flag:"wx"})).catch(()=>{process.exitCode=1;});
}
module.exports={build,contextTrial,runBounded,attachSportsbook};
