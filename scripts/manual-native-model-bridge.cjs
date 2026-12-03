"use strict";
// Restricted native manual-board model bridge. Not the scheduled freeze or public PickFinder lane.
const {archiveFrom,immutable,sha,rosterJoin}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {asOfIdentity}=require("./current-independent-identity.cjs");
const {fromPartner,exactOffers,history}=require("./morning-paper-research.cjs");
const {frame}=require("../src/morning-paper-calibration.cjs");
const {tierResearch}=require("../src/archived-tier-threshold-research.cjs");
const {season}=require("./dfs-research-history.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const dt=Date.parse,enc=x=>Buffer.from(JSON.stringify(x)+"\n"),hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const manifest=Object.freeze({date:"2026-12-03",version:"v1",runId:"47162643313",sport:"NHL",count:3723,digest:"8a003953033fd964ba03625d15c0d826fc867a4633b8df98d4afd0335fb8f76a"});
function contract(m){
 if(!/^\d{4}-\d\d-\d\d$/.test(m.date)||!/^v\d+$/.test(m.version)||!/^\d+$/.test(m.runId)||!["NHL","NBA","NFL"].includes(m.sport)||!Number.isSafeInteger(m.count)||m.count<1||m.count>25000||!hash(m.digest))throw Error("invalid_manifest");
 return "morning/manual-recovery/"+m.date+"/"+m.version;
}
function inDate(t,date){return Number.isFinite(dt(t))&&dayClock(dt(t)).date===date;}
async function readScope(a,m,evaluatedAt){
 const base=contract(m),prefix=base+"/PrizePicks/"+m.sport,read=async k=>JSON.parse(await a.read(k));
 const summary=await read(base+"/summary.json"),claim=await read(base+"/claim.json"),receipt=await read(prefix+"-receipt.json");
 const matches=summary.scopes?.filter(x=>x.platform==="PrizePicks"&&x.sport===m.sport);
 if(summary.kind!=="manual_board_recovery_receipt_v1"||summary.trigger!=="push"||summary.originalSlot!==null||summary.scheduledCaptureVerified!==false||
  summary.status!=="manual_recovery_evaluated"||summary.paidRequests!==0||summary.rawRowsPublished!==0||
  claim.runId!==m.runId||claim.at!==summary.startedAt||!Array.isArray(matches)||matches.length!==1||
  JSON.stringify(matches[0])!==JSON.stringify(receipt)||receipt.status!=="manual_archive_readback_verified"||
  receipt.count!==m.count||receipt.sha256!==m.digest||
  ![summary.startedAt,receipt.observedAt,receipt.readbackAt].every(t=>inDate(t,m.date))||
  !(dt(summary.startedAt)<=dt(receipt.observedAt)&&dt(receipt.observedAt)<=dt(receipt.readbackAt)&&dt(receipt.readbackAt)<=dt(evaluatedAt)))throw Error("invalid_manual_receipt");
 const raw=await a.read(prefix+"-"+m.digest+".json");
 if(!Buffer.isBuffer(raw)||sha(raw)!==m.digest)throw Error("invalid_manual_digest");
 const d=JSON.parse(raw);
 if(d.kind!=="manual_direct_partner_observation_v1"||d.source!=="partner-api.prizepicks.com"||d.sport!==m.sport||
  d.observedAt!==receipt.observedAt||d.originalAppVerified!==false||JSON.stringify(d.columns)!==JSON.stringify(COLUMNS)||
  !Array.isArray(d.rows)||d.rows.length!==m.count||!d.rows.every(x=>Array.isArray(x)&&x.length===COLUMNS.length))throw Error("invalid_manual_source");
 return {base,d,receipt};
}
async function run(a,{m=manifest,clock=()=>new Date().toISOString(),revision=process.env.GITHUB_SHA,loadIdentities=at=>asOfIdentity(a,at),loadHistory=history}={}){
 const evaluatedAt=clock();
 if(!Number.isFinite(dt(evaluatedAt))||!/^[a-f0-9]{40}$/.test(revision??""))throw Error("invalid_research_clock");
 const {base,d,receipt}=await readScope(a,m,evaluatedAt),at=d.observedAt,sport=m.sport;
 const {events,diagnostics}=await loadIdentities(at);
 const source=fromPartner(sport,d.rows,at,{allTiers:true}).filter(x=>x.identity);
 const audit=rosterJoin(sport,source,events,at);
 const offers=exactOffers(source,sport,events,at,"PrizePicks");
 const past=loadHistory(ROOT,at,{context:true}).filter(x=>x.sport===sport).map(x=>({...x,season:x.season??season(x.sport,x.startAt,x.eventId)}));
 const tier=tierResearch(offers,past,at);
 // Standard incumbent runs in a derivative only; do not write a freeze receipt.
 // Slot is used solely as the existing frame API's internal schema argument.
 const f=frame(offers.filter(o=>o.tier==="standard"),past,{clock:at,obs:at,sourceDigest:m.digest,source:"manual_board_historical_research",slot:"09",date:m.date,trigger:"retrospective_manual_research",revision});
 const names=new Map(source.map(o=>[o.offerId,o.identity.player]));
 const byTier={};
 for(const o of source){const t=byTier[o.tier]??={eligible:0,matched:0,historyReady:0};t.eligible++;}
 for(const o of offers)byTier[o.tier].matched++;
 const rows=tier.rows.map(o=>({...o,player:names.get(o.offerId),researchAsOf:at,boardObservedAt:at,evaluatedAt}));
 for(const o of rows)byTier[o.tier].historyReady++;
 // Rank only the restricted historical estimates, within their original tier;
 // no current app availability, participation, exact payout or calibrated probability is implied.
 const ranked=rows.flatMap(o=>o.sides.map(side=>({...o,side,rawEstimate:o.offeredSideMass[side]}))).sort((a,b)=>a.tier.localeCompare(b.tier)||b.rawEstimate-a.rawEstimate||a.offerId.localeCompare(b.offerId)||a.side.localeCompare(b.side));
 const ranks={};for(const x of ranked)x.rankWithinTier=ranks[x.tier]=(ranks[x.tier]??0)+1;
 const packet={kind:"restricted_manual_native_model_rankings_v1",sport,platform:"PrizePicks",boardObservedAt:at,boardReadbackAt:receipt.readbackAt,evaluatedAt,revision,sourceDigest:m.digest,
  retrospectiveOnly:true,prospectiveFreeze:false,scheduledCaptureVerified:false,modelApproved:false,calibrated:false,appAvailabilityVerified:false,positiveParticipationVerified:false,entryPayoutVerified:false,
  standardRows:f.rows.map(({slot,asOf,...x})=>({...x,replayAsOf:asOf})),rankedRows:ranked};
 const raw=enc(packet),packetDigest=await immutable(a,base+"/model-research-v1/PrizePicks/"+sport+"/"+sha(raw)+".json",raw);
 const ageMinutes=(dt(evaluatedAt)-dt(at))/60000;
 return {kind:"manual_native_model_bridge_receipt_v1",status:"restricted_research_archive_verified",sport,platform:"PrizePicks",boardObservedAt:at,evaluatedAt,revision,sourceDigest:m.digest,packetDigest,archiveReadbackVerified:true,
  archivedRows:m.count,eligibleScopes:source.length,matchedOffers:offers.length,historyReady:tier.rows.length,standardModelRows:f.rows.length,rankedResearchSides:ranked.length,
  distinctResearchEvents:new Set(rows.map(x=>x.eventId)).size,byTier,byMarketTier:tier.counts,identityExclusions:audit.counts,identityContext:diagnostics,historyExclusions:tier.states,standardExclusions:f.states,
  sourceAgeMinutes:ageMinutes,currentBoardFresh:ageMinutes<=30,currentQualifiedPicks:0,retrospectiveOnly:true,prospectiveFreeze:false,scheduledCaptureVerified:false,modelApproved:false,calibrated:false,providerRequests:0,paidRequests:0,rawRowsPublished:0};
}
if(require.main===module)run(archiveFrom(process.env)).then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(JSON.stringify({status:"manual_native_model_bridge_failed",reason:/^(invalid_|r2_|immutable_)[a-z_]+$/.test(e.message)?e.message:"research_context_unverified",providerRequests:0,paidRequests:0,rawRowsPublished:0}));process.exitCode=1;});
module.exports={readScope,run,manifest};
