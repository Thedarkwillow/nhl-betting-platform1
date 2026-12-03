"use strict";
const {archiveFrom,immutable,sha,rosterJoin}=require("./morning-board-identity-join.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {build}=require("./build-current-prop-identity-context.cjs");
const {history,fromPartner,exactOffers}=require("./morning-paper-research.cjs");
const {offers:underOffers}=require("./morning-underdog-paper-input.cjs");
const {frame}=require("../src/morning-paper-calibration.cjs");
const {tierResearch}=require("../src/archived-tier-threshold-research.cjs");
const {season}=require("./dfs-research-history.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const {reviewedBindings,bindNative}=require("./esports-paper-input-bridge.cjs");
const {read:readCurrent,current}=require("./current-independent-identity.cjs");
const {cachedIdentities}=require("./replay-odds-dfs-identities.cjs");
const priorManifest=require("../research/odds-dfs-replay/2026-12-01-09.json");
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const date="2026-12-02",base="morning/manual-recovery/"+date+"/v2",out=base+"/retrospective-model-v1";
const dt=Date.parse,encode=x=>Buffer.from(JSON.stringify(x)+"\n"),digest=x=>/^[a-f0-9]{64}$/.test(x??"");
const pinned=[
 ["PrizePicks","NHL",991,"8b199b0b8724f0c970819308f8168d49f761377363ff8a1a245b487e39831ad8"],
 ["PrizePicks","NFL",4845,"ac09e5f7b4716a2b3ab816f43169a2381f9fe40fb79ab7daa7207f3e0e247b97"],
 ["Underdog","NFL",2715,"fd6487bd32675bdeb2b239a82852f5f40fa4d7101606e431acbfb559ef12f7f6"],
 ["Underdog","NBA",1322,"9ffa3ee78055aa9800677303fea4f7659e57d4f2ef643a0b56b554e240975d06"],
 ["Underdog","NHL",424,"6382cd5406a48794270e7a5459b649af8a65824d45f6104f556ee34eee891526"],
 ["Underdog","CS2",191,"be58c113f575e2d58d06ed41018c685de7c6bc2333b89ac73d471cea8c5e071d"],
 ["Underdog","VALORANT",10,"31e6a556e447cfb8021d1b59769046af30bd9009a85af456372ed13c434f825e"],
 ["Underdog","DOTA2",38,"9ee5c6aec250ea721ca8eef477b846fa4712fe21d9c23d6a5ff4d949fcc13561"]
];
const parse=b=>JSON.parse(b.toString());
async function readScope(a,s,summary){
 const [platform,sport,count,hash]=s,raw=await a.read(base+"/"+platform+"/"+sport+"-receipt.json"),r=parse(raw);
 const logged=summary.scopes.find(x=>x.platform===platform&&x.sport===sport);
 if(JSON.stringify(logged)!==JSON.stringify(r)||r.count!==count||r.sha256!==hash||r.status!=="manual_archive_readback_verified"||
 !sameSlot(r.observedAt,date,"09")||!sameSlot(r.readbackAt,date,"09")||!(dt(summary.startedAt)<=dt(r.observedAt)&&dt(r.observedAt)<=dt(r.readbackAt)))throw Error("invalid_manual_scope_receipt");
 const b=await a.read(base+"/"+platform+"/"+sport+"-"+hash+".json");
 if(!Buffer.isBuffer(b)||sha(b)!==hash)throw Error("invalid_manual_scope_digest");
 const d=parse(b);
 if(d.sport!==sport||d.observedAt!==r.observedAt||d.originalAppVerified!==false||!Array.isArray(d.rows)||d.rows.length!==count)throw Error("invalid_manual_scope_contract");
 if(platform==="PrizePicks"){
  if(d.kind!=="manual_direct_partner_observation_v1"||d.source!=="partner-api.prizepicks.com"||JSON.stringify(d.columns)!==JSON.stringify(COLUMNS)||
  !d.rows.every(x=>Array.isArray(x)&&x.length===COLUMNS.length))throw Error("invalid_partner_contract");
 }else if(d.kind!=="manual_native_underdog_observation_v1"||d.source!=="https://api.underdogfantasy.com/v1/over_under_lines"||!digest(d.sourceDigest)||
 !Number.isFinite(dt(d.httpDate))||Math.abs(dt(d.httpDate)-dt(d.observedAt))>120000||new Set(d.rows.map(x=>x.offerId)).size!==count)throw Error("invalid_native_contract");
 return {r,d};
}
async function nbaExisting(a){
 const results=[];
 for(const slot of ["06","09"]){
  const prefix="morning/"+date+"/"+slot+"/partner-prizepicks/NBA",raw=await a.read(prefix+"-scheduled-receipt.json",{missingOk:true});
  if(!raw){results.push({slot,status:"no_verified_partner_receipt"});continue;}
  const r=parse(raw),b=await a.read(prefix+".json",{missingOk:true});
  if(!b||r.kind!=="scheduled_direct_partner_scope_receipt_v1"||r.date!==date||r.slot!==slot||r.sport!=="NBA"||
   !digest(r.sha256)||sha(b)!==r.sha256||!sameSlot(r.observedAt,date,slot)||!sameSlot(r.readbackAt,date,slot)||
   dt(r.observedAt)>dt(r.readbackAt)||!Number.isSafeInteger(r.count)||r.count<=0)throw Error("invalid_nba_partner_receipt");
  const d=parse(b);
  if(d.kind!=="original_partner_projection_snapshot_v1"||d.source!=="partner-api.prizepicks.com"||d.sport!=="NBA"||d.observedAt!==r.observedAt||
   d.schedule?.runId!==r.runId||JSON.stringify(d.columns)!==JSON.stringify(COLUMNS)||!Array.isArray(d.rows)||d.rows.length!==r.count)throw Error("invalid_nba_partner_board");
  results.push({slot,status:"existing_scheduled_partner_archive_verified",count:r.count,archiveDigest:r.sha256,observedAt:r.observedAt});
 }
 return results;
}
// Reuse verified packets only at their actual availability clocks. The pinned
// December 1 replay packet was itself created after the underlying source observations.
async function identityContext(a,at,{local=()=>build(ROOT,at).events,read=readCurrent,cached=cachedIdentities}={}){
 const events=local(),status={localEvents:events.length,currentEvents:0,priorEvents:0,currentStatus:"unavailable",priorStatus:"unavailable"};
 const source="Independent schedule and roster archive";
 try{
  const p=await read(a,at),x=p.events.map(e=>({...e,source}));
  events.push(...x);status.currentEvents=x.length;status.currentStatus=p.digests.length?"verified":"no_receipt";
 }catch{status.currentStatus="unverified";}
 // The older replay's individual observedAt timestamps are not sufficient proof
 // of packet availability. Read each known digest and enforce its computedAt.
 try{
  const p=await cached(a,priorManifest),x=[];
  for(const h of p.reusedIdentityDigests){
   const b=await a.read("morning/"+priorManifest.date+"/"+priorManifest.targetSlot+"/odds-dfs/replay-identity-"+h+".json");
   if(!Buffer.isBuffer(b)||sha(b)!==h)throw Error("identity_digest");
   const d=parse(b);
   if(d.kind!=="independent_dfs_identity_replay_context_v1"||d.sourceRun!==priorManifest.sourceRun||!Number.isFinite(dt(d.computedAt)))throw Error("identity_contract");
   if(dt(d.computedAt)>dt(at))continue;
   x.push(...d.events.filter(e=>dt(e.observedAt)<=dt(d.computedAt)).map(e=>({...e,observedAt:d.computedAt,source})));
  }
  const usable=current(x,at);events.push(...usable);status.priorEvents=usable.length;status.priorStatus="verified";
 }catch{status.priorStatus="unverified";}
 return {events,status};
}
function diagnostics(source,sport,events,at){
 const eligible=source.filter(x=>x.identity),all=rosterJoin(sport,eligible,events,at),byMarket={};
 for(const x of eligible){const k=x.market??"unmapped";byMarket[k]??={eligible:0,matched:0};byMarket[k].eligible++;}
 const ids=new Set(all.resolved.map(x=>x.offerId));
 for(const x of eligible)if(ids.has(x.offerId))byMarket[x.market??"unmapped"].matched++;
 return {counts:all.counts,byMarket,matched:all.matchedRows};
}
// Postgame reconciliation ONLY: these facts cannot be used as pregame identity or model predictions.
function nbaFinalThresholds(offers,docs,observedAt,evaluatedAt){
 const norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
 const team=x=>({NY:"NYK",GS:"GSW",NO:"NOP",SA:"SAS",UTAH:"UTA"}[String(x??"").toUpperCase()]??String(x??"").toUpperCase());
 const rows=[],counts={},groups=new Map(),byTier={},byMarket={};
 const tally=k=>counts[k]=(counts[k]??0)+1;
 const vals=require("../src/morning-prop-market-history.cjs").values;
 for(const d of docs){
  if(d.kind!=="nba_official_web_final_history_v1"||d.source!=="nba.com official game box score"||d.officialFinalClockVerified!==true||
   !String(d.gameId).padStart(10,"0").startsWith("002")||!digest(d.sourceResponseSha256)||
   !(dt(observedAt)<dt(d.startAt)&&dt(d.startAt)<dt(d.capturedAt)&&dt(d.capturedAt)<=dt(evaluatedAt)))continue;
  for(const p of d.rows??[]){
   if(p.gameId!==d.gameId||p.appeared!==true||p.identityVerified!==true||p.officialGameFinalVerified!==true||!Number.isSafeInteger(p.playerId)||!p.player||!p.team||!p.opponent||p.team===p.opponent)continue;
   const k=JSON.stringify([dt(d.startAt),team(p.team),team(p.opponent),norm(p.player)]);
   const group=groups.get(k)??[];group.push({eventId:String(d.gameId),playerId:String(p.playerId),sourceDigest:d.sourceResponseSha256,availableAt:d.capturedAt,values:vals("NBA",p)});groups.set(k,group);
  }
 }
 const matched=[];
 for(const o of offers){
  const e=o.identity;
  if(!e||e.sport!=="NBA"||o.period!=="full_game"||dt(e.observedAt)!==dt(observedAt)||!Number.isFinite(o.line)||!Number.isInteger(o.line*2)||!Array.isArray(o.sides)||!o.sides.length||!e.player||!e.team||!e.opponent){tally("invalid_offer_scope");continue;}
  const k=JSON.stringify([dt(e.startAt),team(e.team),team(e.opponent),norm(e.player)]),g=groups.get(k)??[];
  if(!g.length){tally("no_exact_final_appearance");continue;}
  const signatures=new Set(g.map(p=>JSON.stringify([p.eventId,p.playerId,p.values[o.market]??null])));
  if(signatures.size!==1){tally("conflicting_final_appearance");continue;}
  const p=g[0],v=p.values[o.market];
  if(!Number.isSafeInteger(v)){tally("market_result_unavailable");continue;}
  matched.push({o,p,v});
 }
 const playerForward=new Map(),playerReverse=new Map(),eventForward=new Map(),eventReverse=new Map();
 const add=(m,k,v)=>{if(!m.has(k))m.set(k,new Set());m.get(k).add(v);};
 for(const {o,p} of matched){add(playerForward,o.providerPlayerId,p.playerId);add(playerReverse,JSON.stringify([p.eventId,p.playerId]),o.providerPlayerId);add(eventForward,o.providerEventId,p.eventId);add(eventReverse,p.eventId,o.providerEventId);}
 for(const {o,p,v} of matched){
  if(playerForward.get(o.providerPlayerId).size!==1||playerReverse.get(JSON.stringify([p.eventId,p.playerId])).size!==1||eventForward.get(o.providerEventId).size!==1||eventReverse.get(p.eventId).size!==1){tally("conflicting_provider_identity");continue;}
  const outcome=v>o.line?"higher":v<o.line?"lower":"tie";
  tally("official_threshold_resolved");
  for(const [m,k] of [[byTier,o.tier],[byMarket,o.market]]){const z=m[k]??={higher:0,lower:0,tie:0};z[outcome]++;}
  rows.push({offerId:o.offerId,providerPlayerId:o.providerPlayerId,providerEventId:o.providerEventId,playerId:p.playerId,eventId:p.eventId,market:o.market,period:o.period,line:o.line,tier:o.tier,nativeOffer:o.nativeOffer,offeredSides:o.sides,actual:v,outcome,finalEvidenceDigest:p.sourceDigest,finalAvailableAt:p.availableAt});
 }
 return {rows,counts,byTier,byMarket,retrospectiveOnly:true,prospectiveForecasts:0,platformSettlementVerified:false,modelHitRate:null};
}
async function run(a,{clock=()=>new Date().toISOString(),revision=process.env.GITHUB_SHA,loadHistory=history,loadIdentities=(at)=>identityContext(a,at),loadBindings=reviewedBindings,loadNbaFinals=()=>require('./report-native-workload-matchup.cjs').archive(ROOT,'NBA'),expected=pinned}={}){
 const evaluatedAt=clock(),summary=parse(await a.read(base+"/summary.json")),claim=parse(await a.read(base+"/claim.json"));
 if(summary.kind!=="manual_board_recovery_receipt_v1"||summary.trigger!=="push"||summary.originalSlot!==null||summary.scheduledCaptureVerified!==false||summary.paidRequests!==0||summary.rawRowsPublished!==0||
  summary.status!=="manual_recovery_evaluated"||!Array.isArray(summary.scopes)||claim.runId!=="46932211195"||claim.at!==summary.startedAt||
  !sameSlot(summary.startedAt,date,"09")||!(dt(summary.startedAt)<dt(evaluatedAt))||!/^[a-f0-9]{40}$/.test(revision??""))throw Error("invalid_manual_summary");
 const results=[];
 for(const s of expected){
  const [platform,sport,count]=s;
  try{
   const {r,d}=await readScope(a,s,summary),at=r.observedAt;
   if(["NBA","NFL","NHL"].includes(sport)){
    const source=platform==="PrizePicks"?fromPartner(sport,d.rows,at):underOffers({...d,at},at,sport);
    const context=await loadIdentities(at),events=Array.isArray(context)?context:context.events;
    const audit=diagnostics(source,sport,events,at);
    const matched=exactOffers(source,sport,events,at,platform);
    const byMarket=audit.byMarket;
    // Reuse the existing baseline algorithm at historical observation time. Never write a normal freeze frame or prospective cohort.
    const past=loadHistory(ROOT,at,{context:true});
    const f=frame(matched,past,{clock:at,obs:at,sourceDigest:r.sha256,source:"manual_archive_retrospective",slot:"09",date,trigger:"retrospective_manual_replay",revision});
    const rows=f.rows.map(({asOf,slot,...x})=>({...x,replayAsOf:asOf}));
    for(const x of Object.values(byMarket))x.modelRows=0;
    for(const x of rows)if(byMarket[x.market])byMarket[x.market].modelRows++;
    const packet={kind:"restricted_manual_board_retrospective_model_v1",platform,sport,observedAt:at,evaluatedAt,revision,sourceDigest:r.sha256,
     retrospectiveOnly:true,prospectiveFreeze:false,calibrationApproved:false,rows};
    const digest=await immutable(a,out+"/"+platform+"/"+sport+"/"+sha(encode(packet))+".json",encode(packet));
    // Preserve alternate offer tiers and source side IDs in a separate derivative.
    const allSource=platform==="PrizePicks"?fromPartner(sport,d.rows,at,{allTiers:true}):underOffers({...d,at},at,sport,{allTiers:true});
    const tierOffers=exactOffers(allSource,sport,events,at,platform),tier=tierResearch(tierOffers,past.map(x=>({...x,season:x.season??season(x.sport,x.startAt,x.eventId)})),at);
    const eligibleByTier={};for(const x of allSource.filter(x=>x.identity))eligibleByTier[x.tier]=(eligibleByTier[x.tier]??0)+1;
    const tierPacket={kind:"restricted_manual_archive_tier_history_v1",platform,sport,observedAt:at,evaluatedAt,revision,sourceDigest:r.sha256,
     ...tier,prospectiveFreeze:false,modelApproved:false};
    const tierDigest=await immutable(a,out+"/"+platform+"/"+sport+"/tier-history-"+sha(encode(tierPacket))+".json",encode(tierPacket));
    let finalThresholdRecovery=null;
    if(platform==="Underdog"&&sport==="NBA"){
     const final=nbaFinalThresholds(allSource,loadNbaFinals(),at,evaluatedAt);
     const bytes=encode({kind:"restricted_manual_nba_postgame_thresholds_v1",sourceDigest:r.sha256,observedAt:at,evaluatedAt,revision,...final});
     const packetDigest=await immutable(a,out+"/"+platform+"/"+sport+"/final-thresholds-"+sha(bytes)+".json",bytes);
     const {rows,...counts}=final;finalThresholdRecovery={...counts,resolved:rows.length,packetDigest};
    }
    results.push({finalThresholdRecovery,platform,sport,archivedRows:count,eligibleOfferScopes:source.filter(x=>x.identity).length,matchedOffers:matched.length,retrospectiveModelRows:rows.length,identityContext:context.status??{},identityExclusions:audit.counts,byMarket,excluded:f.states,packetDigest:digest,status:"retrospective_model_evaluated",
     tierHistory:{eligibleByTier,matchedOffers:tierOffers.length,historyReady:tier.rows.length,byTier:tier.counts,excluded:tier.states,packetDigest:tierDigest,modelCalibrated:false,entryPayoutVerified:false}});
   }else{
    const bindings=await loadBindings(a,()=>at);
    const x=bindNative({...d,at},r.sha256,bindings.rows,at);
    // No forward esports frame or calibration promotion. Archive only reviewed, as-of identity/scope bindings.
    const packet={kind:"restricted_manual_esports_retrospective_bindings_v1",platform,sport,observedAt:at,evaluatedAt,revision,sourceDigest:r.sha256,retrospectiveOnly:true,prospectiveFreeze:false,rows:x.rows};
    const digest=await immutable(a,out+"/"+platform+"/"+sport+"/"+sha(encode(packet))+".json",encode(packet));
    results.push({platform,sport,archivedRows:count,independentlyBoundOffers:x.rows.length,bindingStatus:bindings.status,excluded:x.excluded,packetDigest:digest,status:"retrospective_binding_evaluated"});
   }
  }catch(e){results.push({platform,sport,archivedRows:count,status:"archive_or_model_evidence_unverified",reason:/^(invalid_|r2_|immutable_)[a-z_]+$/.test(e.message)?e.message:"context_or_model_unverified"});}
 }
 let nba;
 try{nba=await nbaExisting(a);}catch{nba=[{status:"existing_nba_archive_unverified"}];}
 return {kind:"manual_board_model_replay_receipt_v1",evaluatedAt,revision,retrospectiveOnly:true,scheduledCaptureVerified:false,prospectiveForecasts:0,modelApproved:false,providerRequests:0,paidRequests:0,rawRowsPublished:0,results,nbaRecovery:{originalManualStatus:"provider_refused",retry:"held_unknown_401_403_or_429",existingPartnerArchives:nba}};
}
if(require.main===module)run(archiveFrom(process.env)).then(x=>{console.log(JSON.stringify(x));if(x.results.some(r=>r.status==="archive_or_model_evidence_unverified"))process.exitCode=1;}).catch(e=>{console.error(JSON.stringify({status:"manual_replay_failed",reason:/^(invalid_|r2_|immutable_)[a-z_]+$/.test(e.message)?e.message:"unverified",providerRequests:0,paidRequests:0,rawRowsPublished:0}));process.exitCode=1;});
module.exports={readScope,nbaExisting,run,pinned,identityContext,diagnostics,nbaFinalThresholds};
