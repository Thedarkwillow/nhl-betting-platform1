'use strict';
// Public, already-authorized PickFinder sporting observations only. Read existing frozen
// model outputs; no new model fitting, paid requests, private archive or wager actions.
const fs=require('node:fs'),path=require('node:path');
const {load,sourceClockQuotes,scope}=require('./pickfinder-public-evidence-audit.cjs');
const {history,aliases}=require('./pickfinder-public-model-validation.cjs');
const {sameSlot}=require('../src/public-morning-board-proof.cjs');
const dt=Date.parse,hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rev=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const fresh=(t,at,ms)=>Number.isFinite(dt(t))&&dt(t)<=at&&at-dt(t)<=ms;
const tiers=['standard','goblin','demon'];
const maxBoardAge=30*60000;
function currentPartition(b,at){
 const m=b?.m;
 return m?.authenticated===true&&m.boardState==='populated'&&
  m.pageTraversalComplete===true&&m.lastPageReached===true&&
  m.health?.wrongSport===0&&m.health?.priceConflictKeys===0&&hash(b.digest)&&
  Number.isFinite(dt(b.first))&&dt(b.first)<=at&&fresh(m.lastObservedAt,at,maxBoardAge)&&
  Number.isFinite(dt(m.firstObservedAt))&&dt(m.firstObservedAt)<=dt(m.lastObservedAt)&&
  dt(m.lastObservedAt)<=dt(b.first)+999;
}
function currentOffer(o,b,at){
 return o?.sport===b.m.sport&&o.book===b.m.book&&o.eventId&&o.detailId&&o.player&&
  fresh(o.observedAt,at,maxBoardAge)&&dt(o.observedAt)>=dt(b.m.firstObservedAt)&&
  dt(o.observedAt)<=dt(b.m.lastObservedAt)&&Number.isFinite(dt(o.startAt))&&
  dt(o.startAt)>at+900000&&Number.isFinite(o.line)&&['Higher','Lower'].includes(o.side)&&
  tiers.includes(o.tier);
}

// Counts-only independent NHL archive adapter. Explicitly reconstruct every public field;
// restricted player-level rows, model side estimates and arbitrary source fields never pass through.
function independentReadiness(x,at){
 if(!x||x.kind!=='independent_nhl_model_readiness_v1'||x.source!=='partner-api.prizepicks.com'||
 !rev(x.revision)||!hash(x.sourceDigest)||!/^\d+$/.test(x.sourceRun??'')||!Number.isSafeInteger(x.archivedRows)||x.archivedRows<=0||x.archivedRows>25000||
 !Number.isFinite(dt(x.evaluatedAt))||dt(x.evaluatedAt)>at||dt(x.evaluatedAt)<dt(x.sourceObservedAt)||
 x.retrospectiveOnly!==true||x.prospectiveFreeze!==false||x.modelApproved!==false||x.calibrated!==false||
 x.originalPlatformVerified!==false||x.paidRequests!==0||x.providerRequests!==0||x.rawRowsPublished!==0)return null;
 const lane=x.sourceLane??'manual_dec03';
 const manual=lane==='manual_dec03'&&x.sourceRun==='47162643313'&&x.sourceDigest==='8a003953033fd964ba03625d15c0d826fc867a4633b8df98d4afd0335fb8f76a'&&x.sourceObservedAt==='2026-12-03T17:28:24.220Z'&&x.archivedRows===3723;
 const scheduled=lane==='scheduled_partner'&&x.archivedRows>=200&&sameSlot(x.sourceObservedAt,x.sourceDate,x.sourceSlot);
 if(!manual&&!scheduled)return null;
 const byTier={};
 for(const tier of tiers){
  const v=x.byTier?.[tier],fields=['archivedEligibleOffers','identityMatchedOffers','historyReadyOffers','researchSideRows','stillFutureOffers','projectedRoleOffers','reportedUnavailableOffers','unknownAvailabilityOffers','currentVerifiedOffers','positiveParticipationOffers','calibratedRows','publicRankedRows'];
  if(!v||!hash(v.restrictedPacketDigest)||!fields.every(k=>Number.isSafeInteger(v[k])&&v[k]>=0)||
   v.identityMatchedOffers>v.archivedEligibleOffers||v.historyReadyOffers>v.identityMatchedOffers||
   v.researchSideRows<v.historyReadyOffers||v.researchSideRows>2*v.historyReadyOffers||
   v.stillFutureOffers>v.historyReadyOffers||v.projectedRoleOffers+v.reportedUnavailableOffers+v.unknownAvailabilityOffers!==v.stillFutureOffers||
   ['currentVerifiedOffers','positiveParticipationOffers','calibratedRows','publicRankedRows'].some(k=>v[k]!==0))return null;
  byTier[tier]={...Object.fromEntries(fields.map(k=>[k,v[k]])),restrictedPacketDigest:v.restrictedPacketDigest};
 }
 if(tiers.reduce((n,k)=>n+byTier[k].archivedEligibleOffers,0)>x.archivedRows)return null;
 return {source:x.source,sourceRun:x.sourceRun,sourceLane:lane,sourceDate:manual?'2026-12-03':x.sourceDate,sourceSlot:manual?null:x.sourceSlot,sourceDigest:x.sourceDigest,sourceObservedAt:x.sourceObservedAt,
  evaluatedAt:x.evaluatedAt,modelRevision:x.revision,archivedRows:x.archivedRows,byTier,
  reason:fresh(x.sourceObservedAt,at,maxBoardAge)?'research_only_original_offer_availability_and_calibration_unverified':'archived_board_stale',
  researchOnly:true,calibrated:false,originalPlatformVerified:false,prospectiveFreeze:false,playerPublicationApproved:false,playerPublicationReason:'partner_feed_redistribution_rights_not_documented'};
}

function build({archive,forecasts,grades=[],clock,independentNhl=null}){
 const at=dt(clock);if(!Number.isFinite(at))throw Error('clock');
 const sports=['nba','nhl','nfl','cs2','valorant','dota2','lol','cod'];
 const bySport=Object.fromEntries(sports.map(s=>[s,{freshOffers:0,archivedModelRows:0,rankedRows:0,reason:'no_public_model_adapter_output'}]));
 const offers=new Map(),excluded={},rows=[],seen=new Set(),withheldPartitions=new Set();
 const reject=k=>{excluded[k]=(excluded[k]||0)+1;};
 const key=(event,detail,market,line,side,tier)=>JSON.stringify([event,detail,market,line,side,tier]);
 const books=archive.latest.filter(b=>b.m.book==='prizepicks');
 if(archive.invalid.length===0)for(const b of books){
  if(!bySport[b.m.sport])continue;
  if(!currentPartition(b,at)){withheldPartitions.add(b.m.sport);continue;}
  for(const o of b.offers||[]){
   if(!currentOffer(o,b,at))continue;
   bySport[o.sport].freshOffers++;
   const k=key(o.eventId,o.detailId,o.market,o.line,o.side,o.tier),a=offers.get(k)||[];
   a.push({o,b});offers.set(k,a);
  }
 }
 for(const f of forecasts){
  if(f.doc?.kind!=='pickfinder_public_nba_shadow_forecasts_v1'||!hash(f.digest)||!rev(f.commit)||!Number.isFinite(dt(f.first))||dt(f.first)>at||!Number.isFinite(dt(f.doc.generatedAt))||dt(f.doc.generatedAt)>dt(f.first)+999)continue;
  for(const p of f.doc.rows||[]){
   if(p.book!=='prizepicks')continue;
   bySport.nba.archivedModelRows++;
   if(archive.invalid.length){reject('invalid_archive');continue;}
   if(p.researchOnly!==true||p.originalPlatformVerified!==false||p.modelApproved!==false||p.probabilityConditionalOnDecided!==true||!rev(p.modelRevision||f.doc.modelRevision)||!rev(p.reviewCommit)||!hash(p.identityEvidenceSha256)||!hash(p.sourceManifestDigest)||!fresh(p.sourceObservedAt,at,30*60000)||dt(p.sourceObservedAt)>dt(f.doc.generatedAt)||!fresh(f.doc.generatedAt,at,30*60000)||!Number.isFinite(dt(p.gameStartAt))||dt(f.first)+900000>=dt(p.gameStartAt)||dt(p.gameStartAt)<=at+900000||!Number.isFinite(p.rawSelectedEstimate)||p.rawSelectedEstimate<0||p.rawSelectedEstimate>1||!Number.isFinite(p.projection)||!Number.isFinite(p.line)||!tiers.includes(p.tier)){reject('forecast_provenance_or_freshness');continue;}
   const market=Object.keys(aliases).find(k=>aliases[k]===p.market);
   const matches=offers.get(key(p.sourceEventId,p.sourceDetailId,market,p.line,p.offeredSide,p.tier))||[];
   if(matches.length!==1){reject('no_unique_current_exact_offer');continue;}
   const {o,b}=matches[0];
   if(b.digest!==p.sourceManifestDigest||o.observedAt!==p.sourceObservedAt||dt(b.first)>dt(f.first)||dt(o.startAt)!==dt(p.gameStartAt)||o.period||o.mapRange||o.gameMode){reject('source_scope_mismatch');continue;}
   const id=JSON.stringify([p.gameId,p.playerId,p.market,p.line,p.offeredSide,p.tier]);
   if(seen.has(id)){reject('duplicate_forecast');continue;}seen.add(id);
   const q=sourceClockQuotes(o,b.sportsbookQuotes||[],f.doc.generatedAt)
    .filter(x=>fresh(x.observedAt,at,300000)&&fresh(x.sourceQuoteAt,at,300000));
   const marketEstimate=q.length?q.reduce((s,x)=>s+(p.offeredSide==='Higher'?x.higher:1-x.higher),0)/q.length:null;
   const opposite=archive.latest.filter(x=>x.m.sport==='nba'&&x.m.book==='underdog'&&currentPartition(x,at))
    .flatMap(x=>(x.offers||[]).filter(v=>currentOffer(v,x,at)))
    .filter(x=>scope(x)===scope(o)&&x.line===o.line&&x.side===o.side&&x.tier===o.tier&&
      dt(x.startAt)===dt(o.startAt)&&Math.abs(dt(x.observedAt)-dt(o.observedAt))<=300000);
   rows.push({sport:'nba',book:'prizepicks',player:o.player,market:p.market,line:p.line,side:p.offeredSide,tier:p.tier,projection:p.projection,rawConditionalEstimate:p.rawSelectedEstimate,observedAt:o.observedAt,forecastAt:f.doc.generatedAt,gameStartAt:p.gameStartAt,forecastDigest:f.digest,modelRevision:p.modelRevision||f.doc.modelRevision,marketEstimate,marketBenchmarkSourceClockVerified:q.length>0,matchedSportsbooks:q.length,exactOtherPlatformObservations:opposite.length===1?1:0,calibrated:false,modelApproved:false,originalPlatformVerified:false,expectedValue:null});
  }
 }
 rows.sort((a,b)=>a.tier.localeCompare(b.tier)||b.rawConditionalEstimate-a.rawConditionalEstimate||a.player.localeCompare(b.player));
 const rank={};for(const row of rows){const k=row.sport+':'+row.tier;row.rankWithinTier=rank[k]=(rank[k]||0)+1;bySport[row.sport].rankedRows++;}
 for(const [s,v] of Object.entries(bySport))v.reason=archive.invalid.length?'invalid_archive':v.rankedRows?'research_only':s==='nba'?v.freshOffers?'no_matching_fresh_immutable_forecast':withheldPartitions.has(s)?'no_current_complete_partition':'no_fresh_clock_verified_offers':'no_public_model_adapter_output';
 const nhl=independentReadiness(independentNhl,at);
 if(nhl){
  bySport.nhl.archivedModelRows=tiers.reduce((n,k)=>n+nhl.byTier[k].researchSideRows,0);
  bySport.nhl.reason=nhl.reason;
 }
 return {independentNhl:nhl,externalPredictionFallback:false,kind:'public_prizepicks_model_ranking_v1',generatedAt:clock,rows,bySport,excluded,archivedForecastFrames:forecasts.length,archivedGradeFrames:grades.length,modelApproved:false,calibrated:false,originalPlatformVerified:false,paidRequests:0,privateRepoUsed:false,source:'existing internal model receipts; legacy NBA evidence and independent NHL archival readiness only',researchOnly:true};
}
function run(root,clock=new Date().toISOString(),independentNhl=null){
 const result=build({archive:load(root,null,{latestOnly:true}),forecasts:history(root,'nba-forecasts'),grades:history(root,'nba-grades'),clock,independentNhl});
 fs.writeFileSync(path.join(root,'data/prizepicks-model-rankings.json'),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify({kind:result.kind,rankedRows:result.rows.length,bySport:result.bySport,excluded:result.excluded,archivedForecastFrames:result.archivedForecastFrames,archivedGradeFrames:result.archivedGradeFrames,paidRequests:0,privateRepoUsed:false}));
 return result;
}
module.exports={build,run,independentReadiness};
if(require.main===module)try{run(fs.realpathSync(process.argv[2]||'.'),new Date().toISOString(),process.argv[3]&&fs.existsSync(process.argv[3])?JSON.parse(fs.readFileSync(process.argv[3],'utf8')):null);}catch{console.error('Public ranking evidence failed closed');process.exitCode=1;}
