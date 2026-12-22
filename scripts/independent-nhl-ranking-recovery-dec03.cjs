"use strict";
// Restricted archival evaluation only. Never creates a freeze or publishes raw offers.
const fs=require("node:fs");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {history,fromPartner,exactOffers}=require("./morning-paper-research.cjs");
const {identityContext}=require("./manual-board-model-replay-dec02.cjs");
const {tierResearch}=require("../src/archived-tier-threshold-research.cjs");
const {season}=require("./dfs-research-history.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const {asOfIdentity}=require('./current-independent-identity.cjs');
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const preview=require("./collect-independent-nhl-preview.cjs");
const dt=Date.parse,enc=x=>Buffer.from(JSON.stringify(x)+"\n");
const date="2026-12-03",base="morning/manual-recovery/"+date+"/v1",tiers=["standard","goblin","demon"];
const pinned={runId:"47162643313",count:3723,sha256:"8a003953033fd964ba03625d15c0d826fc867a4633b8df98d4afd0335fb8f76a",observedAt:"2026-12-03T17:28:24.220Z"};
async function readPinned(a,expected=pinned){
 const parse=async k=>JSON.parse(await a.read(k));
 const s=await parse(base+"/summary.json"),c=await parse(base+"/claim.json");
 const r=await parse(base+"/PrizePicks/NHL-receipt.json");
 const matching=s.scopes?.filter(x=>x.platform==="PrizePicks"&&x.sport==="NHL")??[];
 if(s.kind!=="manual_board_recovery_receipt_v1"||s.status!=="manual_recovery_evaluated"||s.trigger!=="push"||
 s.originalSlot!==null||s.scheduledCaptureVerified!==false||s.paidRequests!==0||s.rawRowsPublished!==0||
 c.runId!==expected.runId||c.at!==s.startedAt||matching.length!==1||JSON.stringify(matching[0])!==JSON.stringify(r)||
 r.status!=="manual_archive_readback_verified"||r.platform!=="PrizePicks"||r.sport!=="NHL"||
 r.count!==expected.count||r.sha256!==expected.sha256||r.observedAt!==expected.observedAt||
 ![s.startedAt,r.observedAt,r.readbackAt].every(t=>sameSlot(t,date,"09"))||
 !(dt(s.startedAt)<=dt(r.observedAt)&&dt(r.observedAt)<=dt(r.readbackAt)))throw Error("manual_nhl_receipt");
 const raw=await a.read(base+"/PrizePicks/NHL-"+r.sha256+".json");
 if(!Buffer.isBuffer(raw)||sha(raw)!==r.sha256)throw Error("manual_nhl_digest");
 const d=JSON.parse(raw);
 if(d.kind!=="manual_direct_partner_observation_v1"||d.source!=="partner-api.prizepicks.com"||
 d.sport!=="NHL"||d.originalAppVerified!==false||d.observedAt!==r.observedAt||
 JSON.stringify(d.columns)!==JSON.stringify(COLUMNS)||!Array.isArray(d.rows)||d.rows.length!==r.count||
 !d.rows.every(x=>Array.isArray(x)&&x.length===COLUMNS.length))throw Error("manual_nhl_contract");
 return {r,d,sourceRun:expected.runId,sourceLane:'manual_dec03',archiveBase:base};
}
function rankTier(rows,tier){
 const ranked=[];
 for(const row of rows.filter(x=>x.tier===tier)){
  const mass=row.estimatedOutcomeMass;
  if(!mass||!["higher","lower","tie"].every(k=>Number.isFinite(mass[k])&&mass[k]>=0&&mass[k]<=1)||
   Math.abs(mass.higher+mass.lower+mass.tie-1)>1e-8)throw Error("invalid_model_mass");
  for(const side of row.sides){
   const value=mass[side.toLowerCase()];
   if(row.offeredSideMass?.[side]!==value)throw Error("invalid_model_side");
   const rankedRow={...row,side,rawOutcomeMass:value,calibrated:false,originalPlatformVerified:false};
   if(row.fullContextSportsbook){
    const {fitByOfferedSide,fit:prior,fitStatus:priorStatus,...sportsbook}=row.fullContextSportsbook;
    const candidate=fitByOfferedSide?.[side]??(row.side===side?prior:null);
    const fit=candidate&&candidate.side===side&&candidate.tier===tier&&candidate.platform===row.platform&&candidate.sport===row.sport&&candidate.market===row.market&&
     (!row.sideTiers||row.sideTiers[side]===tier)?candidate:null;
    rankedRow.fullContextSportsbook={...sportsbook,fit,fitStatus:fit?"verified_positive_exact_same_score_fit":"independent_same_score_market_tier_fit_required"};
   }
   ranked.push(rankedRow);
  }
 }
 return ranked.sort((a,b)=>b.rawOutcomeMass-a.rawOutcomeMass||a.offerId.localeCompare(b.offerId)||a.side.localeCompare(b.side))
 .map((x,i)=>({...x,researchRankWithinTier:i+1}));
}
async function run(a,{clock=()=>new Date().toISOString(),revision=process.env.GITHUB_SHA,
 read=readPinned,identities=at=>identityContext(a,at),loadHistory=history,readPreview=at=>preview.read(a,at)}={}){
 const evaluatedAt=clock();
 if(!Number.isFinite(dt(evaluatedAt))||! /^[a-f0-9]{40}$/.test(revision??""))throw Error("manual_nhl_clock");
 const {r,d,sourceRun=pinned.runId,sourceLane='manual_dec03',archiveBase=base,sourceSlot=null,sourceDate=date}=await read(a),at=r.observedAt;
 if(!(dt(r.readbackAt)<=dt(evaluatedAt)))throw Error("manual_nhl_future_receipt");
 const source=fromPartner("NHL",d.rows,at,{allTiers:true});
 const context=await identities(at);
 const matched=exactOffers(source,"NHL",context.events,at,"PrizePicks");
 const past=loadHistory(ROOT,at,{context:true}).map(x=>({...x,season:x.season??season(x.sport,x.startAt,x.eventId)}));
 const model=tierResearch(matched,past,at);
 let packets=[],availabilityRead="unverified";
 try{packets=await readPreview(evaluatedAt);availabilityRead=packets.length?"preview_readback_verified":"no_current_preview";}catch{}
 const byTier={};
 for(const tier of tiers){
  const ranked=rankTier(model.rows,tier);
  const counts={archivedEligibleOffers:source.filter(x=>x.identity&&x.tier===tier).length,
   identityMatchedOffers:matched.filter(x=>x.tier===tier).length,historyReadyOffers:model.rows.filter(x=>x.tier===tier).length,
   researchSideRows:ranked.length,stillFutureOffers:0,projectedRoleOffers:0,reportedUnavailableOffers:0,unknownAvailabilityOffers:0,
   currentVerifiedOffers:0,positiveParticipationOffers:0,calibratedRows:0,publicRankedRows:0};
  for(const o of model.rows.filter(x=>x.tier===tier&&dt(x.startAt)>dt(evaluatedAt)+900000)){
   counts.stillFutureOffers++;
   const status=preview.lookup(packets,o,evaluatedAt);
   if(status?.status==="injured"||status?.status==="scratched")counts.reportedUnavailableOffers++;
   else if(status?.projectedRole)counts.projectedRoleOffers++;
   else counts.unknownAvailabilityOffers++;
  }
  const packet={kind:"restricted_independent_nhl_tier_research_v1",tier,sourceDigest:r.sha256,sourceObservedAt:at,
   evaluatedAt,revision,model:"archived-tier-threshold-distribution-v1",retrospectiveOnly:true,prospectiveFreeze:false,
   originalPlatformVerified:false,modelApproved:false,calibrated:false,entryPayoutVerified:false,rows:ranked};
  const bytes=enc(packet),hash=sha(bytes);
  await immutable(a,archiveBase+"/independent-nhl-model-v1/"+tier+"/"+hash+".json",bytes);
  byTier[tier]={...counts,restrictedPacketDigest:hash};
 }
 return {kind:"independent_nhl_model_readiness_v1",source:"partner-api.prizepicks.com",sourceRun,sourceLane,sourceSlot,sourceDate,
  sourceDigest:r.sha256,sourceObservedAt:at,evaluatedAt,revision,archivedRows:r.count,byTier,availabilityRead,
  sourceFreshAtEvaluation:dt(evaluatedAt)-dt(at)<=1800000,retrospectiveOnly:true,prospectiveFreeze:false,
  modelApproved:false,calibrated:false,originalPlatformVerified:false,paidRequests:0,providerRequests:0,rawRowsPublished:0};
}
if(require.main===module)run(archiveFrom(process.env)).then(r=>{
 fs.writeFileSync(process.argv[2],JSON.stringify(r,null,2)+"\n");
 console.log(JSON.stringify(r));
}).catch(()=>{console.error("Independent NHL archive/model evidence unavailable; no replacement predictions.");process.exitCode=1;});
module.exports={readPinned,rankTier,run,pinned,base};
