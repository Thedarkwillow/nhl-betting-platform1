"use strict";
// Archive-only research: no operator calls, wagers, prospective freeze or calibration promotion.
const fs=require("node:fs");
const {archiveFrom,sha,immutable,rosterJoin}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const {readScheduled}=require("./independent-nhl-ranking-intake.cjs");
const {asOfIdentity}=require("./current-independent-identity.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {history,fromPartner,exactOffers}=require("./morning-paper-research.cjs");
const {offers:underOffers}=require("./morning-underdog-paper-input.cjs");
const {tierResearch,splitVerifiedAlternateSides}=require("../src/archived-tier-threshold-research.cjs");
const allTierContext=require("./archived-all-tier-context.cjs");
const {season}=require("./dfs-research-history.cjs");
const {rankTier}=require("./independent-nhl-ranking-recovery-dec03.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const {reviewedBindings,bindNative,historicalPackets}=require("./esports-paper-input-bridge.cjs");
const {mapRows}=require("./esports-public-paper.cjs");
const esports=require("../src/esports-research-v1.cjs");
const sports=["NBA","NFL","NHL","CS2","VALORANT","DOTA2","LOL","COD"],trad=sports.slice(0,3),platforms=["PrizePicks","Underdog"];
const dt=Date.parse,hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x),enc=x=>Buffer.from(JSON.stringify(x)+"\n");
const ud="https://api.underdogfantasy.com/v1/over_under_lines",partner="partner-api.prizepicks.com";
const clockDate=x=>dayClock(dt(x)).date;
const read=async(a,k)=>{const b=await a.read(k,{missingOk:true});return b?JSON.parse(b):null;};
const idsValid=ids=>ids.every(x=>typeof x==="string"&&x.length>0)&&new Set(ids).size===ids.length;
function checkBoard(d,r,platform,sport,manual){
 if(!d||d.sport!==sport||d.observedAt!==undefined&&d.observedAt!==r.observedAt||
 !Array.isArray(d.rows)||d.rows.length!==r.count||!Number.isSafeInteger(r.count)||r.count<1||r.count>25000)throw Error("board_contract");
 if(platform==="PrizePicks"){
  if(!trad.includes(sport)||d.source!==partner||d.kind!==(manual?"manual_direct_partner_observation_v1":"original_partner_projection_snapshot_v1")||
   (manual?d.originalAppVerified!==false:d.nativeAppEntitlementVerified!==false)||JSON.stringify(d.columns)!==JSON.stringify(COLUMNS)||
   !d.rows.every(x=>Array.isArray(x)&&x.length===COLUMNS.length)||!idsValid(d.rows.map(x=>x[COLUMNS.indexOf("projectionId")])))throw Error("partner_contract");
 }else if(d.source!==ud||d.kind!==(manual?"manual_native_underdog_observation_v1":"restricted_underdog_native_research_v1")||
  (manual?d.originalAppVerified!==false:d.appAvailabilityVerified!==false)||!hash(d.sourceDigest)||
  !Number.isFinite(dt(d.httpDate))||Math.abs(dt(d.httpDate)-dt(r.observedAt))>120000||!idsValid(d.rows.map(x=>x.offerId)))throw Error("native_contract");
 return d;
}
async function manualScopes(a,date,at,version="v1",explicitRun=null){
 const base=explicitRun?"morning/manual-intake/"+date+"/"+explicitRun:"morning/manual-recovery/"+date+"/"+version;
 const s=await read(a,base+"/summary.json");if(!s)return [];
 const c=await read(a,base+"/claim.json");
 if(s.kind!=="manual_board_recovery_receipt_v1"||!["push","workflow_dispatch"].includes(s.trigger)||
 s.originalSlot!==null||s.scheduledCaptureVerified!==false||s.paidRequests!==0||s.rawRowsPublished!==0||
 !["manual_recovery_evaluated","manual_recovery_no_verified_scopes"].includes(s.status)||
 !c||!/^\d+$/.test(c.runId??"")||explicitRun&&c.runId!==explicitRun||c.at!==s.startedAt||
 !Number.isFinite(dt(s.startedAt))||clockDate(s.startedAt)!==date||dt(s.startedAt)>dt(at)||!Array.isArray(s.scopes)||s.scopes.length>32)throw Error("manual_summary");
 const out=[],seen=new Set();
 for(const q of s.scopes){
  const {platform,sport}=q,k=platform+"/"+sport;
  if(!platforms.includes(platform)||!sports.includes(sport))continue;
  if(seen.has(k))throw Error("manual_duplicate_scope");seen.add(k);
  if(q.status!=="manual_archive_readback_verified"){out.push({platform,sport,status:"capture_unavailable"});continue;}
  try{
   const r=await read(a,base+"/"+k+"-receipt.json");
   if(JSON.stringify(r)!==JSON.stringify(q)||!hash(r.sha256)||clockDate(r.observedAt)!==date||clockDate(r.readbackAt)!==date||
    !(dt(s.startedAt)<=dt(r.observedAt)&&dt(r.observedAt)<=dt(r.readbackAt)&&dt(r.readbackAt)<=dt(at)))throw Error("manual_receipt");
   const bytes=await a.read(base+"/"+k+"-"+r.sha256+".json");
   if(!Buffer.isBuffer(bytes)||sha(bytes)!==r.sha256)throw Error("manual_digest");
   const d=checkBoard(JSON.parse(bytes),r,platform,sport,true);
   out.push({platform,sport,r,d,sourceRun:c.runId,lane:"manual",base});
  }catch{out.push({platform,sport,status:"archive_unverified"});}
 }
 return out;
}
async function nativeScheduled(a,date,slot,sport,at){
 const base="morning/"+date+"/"+slot+"/underdog-native/scheduled",q=await read(a,base+"/"+sport+"-receipt.json");if(!q)return null;
 const kind=trad.includes(sport)?"underdog_scheduled_paper_input_v1":"underdog_scheduled_esports_observation_v1";
 if(q.kind!==kind||q.sport!==sport||q.date!==date||q.slot!==slot||!hash(q.archiveDigest)||!hash(q.sourceDigest)||
 ![q.at,q.readbackAt].every(x=>sameSlot(x,date,slot))||!(dt(q.at)<=dt(q.readbackAt)&&dt(q.readbackAt)<=dt(at)))throw Error("native_receipt");
 const raw=await a.read(base+"/"+sport+"-"+q.archiveDigest+".json");
 if(!Buffer.isBuffer(raw)||sha(raw)!==q.archiveDigest)throw Error("native_digest");
 const d=JSON.parse(raw),r={observedAt:q.at,readbackAt:q.readbackAt,count:q.rows,sha256:q.archiveDigest};
 if(d.platform!=="Underdog"||d.date!==date||d.slot!==slot||(d.trigger!=="schedule"&&!(d.trigger==="workflow_dispatch"&&d.triggerIdentification==="external_in_hour_dispatch"&&q.trigger===d.trigger&&q.triggerIdentification===d.triggerIdentification))||d.at!==q.at||d.sourceDigest!==q.sourceDigest||d.researchOnly!==true)throw Error("native_scope");
 checkBoard(d,r,"Underdog",sport,false);
 return {platform:"Underdog",sport,r,d,sourceRun:null,lane:"scheduled",base};
}
async function discover(a,date,at,manualRun,priorRuns=[]){
 const out=[];
 for(const [platform,sport] of platforms.flatMap(p=>sports.map(s=>[p,s]))){
  if(platform==="PrizePicks"&&!trad.includes(sport))continue;
  for(const slot of ["06","09"])try{
   if(platform==="PrizePicks"){
    const x=await readScheduled(a,date,slot,at,sport);
    if(x)out.push({platform,sport,r:x.r,d:x.d,sourceRun:x.sourceRun,lane:"scheduled",base:x.archiveBase});
   }else{const x=await nativeScheduled(a,date,slot,sport,at);if(x)out.push(x);}
  }catch{out.push({platform,sport,status:"archive_unverified"});}
 }
 for(const [v,run] of [["v1",null],["v2",null],...[...new Set([manualRun,...priorRuns].filter(x=>/^\d+$/.test(x??"")))].slice(0,4).map(run=>["v1",run])])try{out.push(...await manualScopes(a,date,at,v,run));}catch{out.push({status:"manual_manifest_unverified"});}
 return out;
}
// Explicit public derived player-name scope. Owner confirmed partner publication rights
// on Dec 3; other feeds remain counts-only pending their own authorization.
function publicContext(o,obs){
 const c=o.archivedContextShadow;
 if(!c||c.revision!=="independent_all_tier_context_archive_v1"||c.knownThrough!==obs||c.archivalOnly!==true||c.approved!==false)return undefined;
 const status=c.status;
 if(!["paper_challenger","withheld_official_status","withheld_unconfirmed_goalie"].includes(status))return undefined;
 const score=status==="paper_challenger"?o.archivedContextOutcomeMass:null;
 const rank=status==="paper_challenger"?o.archivedContextRankWithinTier:null;
 if(status==="paper_challenger"&&(!Number.isFinite(score)||score<0||score>1||!Number.isSafeInteger(rank)||rank<1))return undefined;
 const {encodeContextMask}=require("../src/public-multisport-research-contract.cjs");
 return {status,score:score===null?null:Math.round(score*1e6)/1e6,rank,
  features:encodeContextMask("features",(c.verifiedSpecialists??[]).map(v=>v.name)),components:encodeContextMask("components",(c.components??[]).map(v=>v.name)),missing:encodeContextMask("missing",c.missing??[]),
  availability:c.availability?.status??"unknown"};
}
function namedPartnerRows(x,rows,source,at){
 if(x.platform!=="PrizePicks"||x.d.source!==partner)return [];
 const names=new Map(source.filter(o=>o.identity).map(o=>[o.offerId,o.identity.player]));
 const teams=new Map(source.filter(o=>o.identity).map(o=>[o.offerId,o.identity]));
 const code=x=>typeof x==="string"&&/^[A-Z0-9]{2,5}$/.test(x)?x:null;
 return rows.flatMap(o=>{
  const player=names.get(o.offerId),tm=code(teams.get(o.offerId)?.team),op=code(teams.get(o.offerId)?.opponent);
  if(typeof player!=="string"||player.length<1||player.length>100||/[\x00-\x1f<>]/.test(player)||!Number.isFinite(o.line)||
   !Number.isFinite(o.rawOutcomeMass)||o.rawOutcomeMass<0||o.rawOutcomeMass>1)return [];
  return [{sport:x.sport,platform:x.platform,source:partner,player,...(tm&&op&&tm!==op?{team:tm,opponent:op}:{}),market:o.market,line:o.line,tier:o.tier,side:o.side,
   observedAt:x.r.observedAt,gameStartAt:o.startAt,sourceDigest:x.r.sha256,rawOutcomeMass:o.rawOutcomeMass,...(o.historyProfile?{historyProfile:o.historyProfile}:{}),
   ...(publicContext(o,x.r.observedAt)?{contextResearch:publicContext(o,x.r.observedAt)}:{}),
   model:"archived-tier-threshold-distribution-v1",calibrated:false,originalPlatformVerified:false,positiveParticipationVerified:false,
   researchOnly:true,archivalOnly:true,notRecommendation:true}];
 });
}
// Restricted Underdog rows: same derived shape as the partner rows, never written to the public report. Used only
// for private Discord delivery from the workflow's temporary directory.
function restrictedUnderdogRows(x,rows,source){
 if(x.platform!=="Underdog")return [];
 const names=new Map(source.filter(o=>o.identity).map(o=>[o.offerId,o.identity.player]));
 return rows.flatMap(o=>{const player=names.get(o.offerId);
  if(typeof player!=="string"||player.length<1||player.length>100||/[\x00-\x1f<>]/.test(player)||!Number.isFinite(o.line))return [];
  return [{sport:x.sport,platform:"Underdog",player,market:o.market,line:o.line,tier:o.tier,observedAt:x.r.observedAt,gameStartAt:o.startAt,
   ...(o.historyProfile?{historyProfile:o.historyProfile}:{}),researchOnly:true,notRecommendation:true,restricted:true}];});
}
// Later independent pregame identity can diagnose an archived mismatch, never change its original forecast clock.
// This diagnostic never substitutes a different kickoff or changes a native offer.
function eventClockDiagnostics(source,sport,events,at){
 const norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
 const aliases={NFL:{jac:"jax",la:"lar",wsh:"was",az:"ari"},NBA:{ny:"nyk",gs:"gsw",no:"nop",sa:"sas",utah:"uta"}};
 const canon=x=>aliases[sport]?.[norm(x)]??norm(x);
 const out={exactPairAndClock:0,recognizedAliasExactClock:0,samePairWithin30Minutes:0,samePairWithinOneDay:0,samePairOtherClock:0,ambiguousPair:0,noTeamPair:0,invalidClock:0};
 for(const o of source){
  const q=o.identity;if(!q)continue;
  const valid=events.filter(e=>e.sport===sport&&dt(e.observedAt)<=dt(at)&&dt(e.startAt)>dt(at)&&e.teams?.length===2);
  if(!Number.isFinite(dt(q.startAt))){out.invalidClock++;continue;}
  const pair=(e,n)=>{const [a,b]=e.teams.map(t=>[t.code,...(t.aliases??[])].map(n));const h=n(q.team),v=n(q.opponent);return !!h&&!!v&&h!==v&&((a.includes(h)&&b.includes(v))||(b.includes(h)&&a.includes(v)));};
  const candidates=valid.filter(e=>pair(e,canon));
  const exact=candidates.filter(e=>dt(e.startAt)===dt(q.startAt)),ids=new Set(exact.map(e=>e.eventId));
  if(ids.size>1){out.ambiguousPair++;continue;}
  if(ids.size===1){if(exact.some(e=>pair(e,norm)))out.exactPairAndClock++;else out.recognizedAliasExactClock++;continue;}
  if(!candidates.length){out.noTeamPair++;continue;}
  const nearest=Math.min(...candidates.map(e=>Math.abs(dt(e.startAt)-dt(q.startAt))));
  if(nearest<=30*60000)out.samePairWithin30Minutes++;else if(nearest<=86400000)out.samePairWithinOneDay++;else out.samePairOtherClock++;
 }
 return out;
}
function laterIdentityDiagnostics(source,sport,events,observedAt,at){
 const later=events.filter(e=>e.sport===sport&&dt(e.observedAt)>dt(observedAt)&&dt(e.observedAt)<=dt(at)&&dt(e.startAt)>dt(at)+900000);
 const offers=source.filter(o=>o.identity&&dt(o.identity.startAt)>dt(at)+900000).map(o=>({...o,identity:{...o.identity,observedAt:at}}));
 const j=rosterJoin(sport,offers,later,at);
 return {checkedAt:at,events:later.length,eligible:j.sourceRows,matched:j.matchedRows,counts:j.counts,eventClocks:eventClockDiagnostics(offers,sport,later,at),originalClockUnchanged:true,prospectiveFreeze:false};
}
async function evaluate(a,x,at,revision,deps={}){
 const {platform,sport,r,d}=x,obs=r.observedAt;
 const result={platform,sport,lane:x.lane,source:d.source,sourceRun:x.sourceRun,sourceDigest:r.sha256,observedAt:obs,archivedRows:r.count,
  freshAtEvaluation:dt(at)-dt(obs)<=1800000,modelApproved:false,originalPlatformVerified:false,positiveParticipationVerified:false,calibrated:false,byTier:{},status:"evaluated"};
 let rows=[],named=[],restricted=[];
 if(trad.includes(sport)){
  const source=platform==="PrizePicks"?fromPartner(sport,d.rows,obs,{allTiers:true}):underOffers({...d,at:obs},obs,sport,{allTiers:true});
  const ctx=await (deps.identities??asOfIdentity)(a,obs);
  const matched=exactOffers(source,sport,ctx.events,obs,platform);
  result.identityDiagnostics={events:ctx.events.filter(e=>e.sport===sport).length,localStatus:ctx.diagnostics?.localStatus??"unknown",archiveStatus:ctx.diagnostics?.archiveStatus??"unknown",join:rosterJoin(sport,source.filter(o=>o.identity),ctx.events,obs).counts};
  if(["NBA","NFL"].includes(sport))result.identityDiagnostics.eventClocks=eventClockDiagnostics(source,sport,ctx.events,obs);
  if(["NBA","NFL"].includes(sport)&&dt(at)>dt(obs)){
   try{const latest=await (deps.identities??asOfIdentity)(a,at);result.laterIdentityDiagnostics=laterIdentityDiagnostics(source,sport,latest.events.filter(e=>Array.isArray(e.identityProofs)&&new Set(e.identityProofs).size>=2&&e.identityProofs.every(hash)),obs,at);}catch{}
  }
  const past=(deps.history??history)(ROOT,obs,{context:true,sport}).filter(x=>x.sport===sport).map(x=>({...x,season:x.season??season(x.sport,x.startAt,x.eventId)}));
  const t=tierResearch(matched,past,obs);
  const selections=offers=>offers.flatMap(o=>splitVerifiedAlternateSides({...o,sport,platform},obs)??[o]);
  const eligibleSides=selections(source.filter(o=>o.identity)),matchedSides=selections(matched);
  result.contextTrial=await (deps.contextTrial??allTierContext.attach)(a,{sport,date:clockDate(obs),observedAt:obs},t.rows,ctx.events,past);
  if(sport==="NFL"&&platform==="PrizePicks")result.requiredNflContext=await require("./nfl-watchlist-context-receipts.cjs").attach(a,{sport,date:clockDate(obs),observedAt:obs},t.rows,{...(deps.nflContextInputs?{loadInputs:deps.nflContextInputs}:{})});
  for(const tier of platform==="PrizePicks"?["standard","goblin","demon"]:["standard","native_variant"]){
   const ranked=rankTier(t.rows,tier);
   result.byTier[tier]={eligible:eligibleSides.filter(o=>o.tier===tier).length,matched:matchedSides.filter(o=>o.tier===tier).length,historyReady:t.rows.filter(o=>o.tier===tier).length,modelRows:ranked.length};
   allTierContext.rankShadow(ranked);
   rows.push(...ranked);
  }
  result.excluded=t.states;
  if(sport==="NHL"){
   const preview=require("./collect-independent-nhl-preview.cjs");
   let packets=[];try{packets=await (deps.preview??preview.read)(a,at);}catch{}
   const v={packets:packets.length,futureOffers:0,projectedRole:0,reportedUnavailable:0,unknown:0,positiveParticipation:0};
   for(const o of t.rows.filter(o=>dt(o.startAt)>dt(at)+900000)){
    v.futureOffers++;const q=preview.lookup(packets,o,at);
    if(["injured","scratched"].includes(q?.status))v.reportedUnavailable++;
    else if(q?.projectedRole)v.projectedRole++;else v.unknown++;
   }
   result.availability=v;
  }
  named=namedPartnerRows(x,rows,source,at);
  // Display-only opponent-allowed research context, as of the capture clock (never a model input).
  try{const idx=require("../src/opponent-allowed-profile.cjs").opponentIndex(past,sport,obs);
   named=named.map(r=>{const p=r.opponent?idx.lookup(r.market,r.opponent):undefined;return p?{...r,opponentProfile:p}:r;});}catch{}
  restricted=restrictedUnderdogRows(x,rows,source);
 }else if(platform==="Underdog"){
  const binding=await (deps.bindings??reviewedBindings)(a,()=>obs);
  const b=bindNative({...d,at:obs},r.sha256,binding.rows,obs);
  // Only history packets whose actual receipt preceded the archived offer can enter.
  const hist=await (deps.esportsHistory??historicalPackets)(a,()=>at);
  const maps=mapRows(hist.packets).filter(p=>dt(p.knownAt)<=dt(obs)).map(p=>p.row);
  rows=b.rows.map(o=>({offer:o,forecast:esports.predict(o,maps)}));
  result.byTier.standard={eligible:d.rows.length,matched:b.rows.length,historyReady:rows.filter(x=>x.forecast.status==="research_only").length,modelRows:rows.filter(x=>x.forecast.status==="research_only").length};
  if(Object.keys(b.scopeLabels??{}).length)console.error(JSON.stringify({status:"esports_unmapped_scope_labels",sport,labels:b.scopeLabels}));
  result.excluded=b.excluded;result.bindingStatus=binding.status;result.historyStatus=hist.status;result.reviewedMapObservations=maps.length;
 }else{result.status="source_scope_not_supported";}
 const packet={kind:"restricted_multisport_board_model_v1",platform,sport,lane:x.lane,observedAt:obs,evaluatedAt:at,sourceDigest:r.sha256,revision,retrospectiveOnly:true,prospectiveFreeze:false,calibrated:false,rows};
 const bytes=enc(packet),digest=sha(bytes);await immutable(a,"morning/multisport-board-model-v1/"+clockDate(obs)+"/"+platform+"/"+sport+"/"+digest+".json",bytes);
 return {result:{...result,packetDigest:digest},named,restricted};
}
// Odds API source-labelled thresholds remain separate from native identity and release claims.
async function oddsEvidence(a,date,at,runs){
 const out=[];
 for(const [slot,lane] of ["06","09"].flatMap(slot=>[[slot,"odds-dfs-scheduled"],...runs.map(id=>[slot,"odds-dfs-nba-manual-"+id])])){
  const base=["morning",date,slot,lane].join("/");
  try{
   const p=await read(a,base+"/run-receipt.json");if(!p)continue;
   const scheduled=lane==="odds-dfs-scheduled",claim=await read(a,base+(scheduled?"/slot-claim.json":"/run-claim.json"));
   if(!claim||p.date!==date||p.targetSlot!==slot||p.archiveLane!==lane||p.originalOfferIdsVerified!==false||
    p.rawRowsPublished!==0||!Number.isFinite(dt(p.startedAt))||!Number.isFinite(dt(p.finishedAt))||
    !(dt(p.startedAt)<=dt(p.finishedAt)&&dt(p.finishedAt)<=dt(at))||!Array.isArray(p.events)||p.events.length>200||
    (scheduled?claim.kind!=="odds_dfs_scheduled_slot_claim_v1"||(p.trigger!=="schedule"&&!(p.trigger==="workflow_dispatch"&&p.triggerIdentification==="external_in_hour_dispatch"&&claim.trigger===p.trigger&&claim.triggerIdentification===p.triggerIdentification))||claim.date!==date||claim.slot!==slot||claim.cron!==p.cron||p.scheduledCaptureVerified!==true:
     claim.kind!=="odds_nba_manual_primary_claim_v1"||p.trigger!=="workflow_dispatch"||claim.runId!==lane.split("-").at(-1)||p.scheduledCaptureVerified!==false))throw Error("odds_receipt");
   const ev=p.events.filter(e=>e.sport==="NBA"&&e.archiveReadbackVerified===true&&e.runId===claim.runId&&
    hash(e.sha256)&&/^[a-f0-9]{32}$/.test(e.eventId??"")&&dt(e.observedAt)<=dt(e.readbackAt)&&dt(e.readbackAt)<=dt(p.finishedAt)&&
    (!scheduled||e.scheduledCaptureVerified===true&&sameSlot(e.observedAt,date,slot)&&sameSlot(e.readbackAt,date,slot)));
   if(!ev.length)continue;
   const later=await require("./current-independent-identity.cjs").asOfIdentity(a,at,{local:()=>require("./build-current-prop-identity-context.cjs").build(require("./build-current-prop-nfl-rush-context.cjs").ROOT,at,{sport:"NBA"}).events}).catch(()=>({events:[]}));
   const integrated=await require("./odds-dfs-model-input.cjs").integrate({...p,events:ev},a,{laterEvents:later.events.filter(x=>x.sport==="NBA"),identityCutoff:at,prospective:scheduled&&process.env.GITHUB_REF==="refs/heads/main"&&process.env.GITHUB_RUN_ATTEMPT==="1"&&["workflow_run","schedule","workflow_dispatch"].includes(process.env.GITHUB_EVENT_NAME)?{revision:process.env.GITHUB_SHA}:null});
   out.push({source:"The Odds API",sport:"NBA",lane:scheduled?"scheduled":"manual",sourceRun:claim.runId,observedAt:ev.map(e=>e.observedAt).sort().at(-1),archiveEvents:ev.length,
    sourceRows:integrated.events.reduce((n,e)=>n+(e.sourceRows??0),0),matchedEvents:integrated.events.filter(e=>e.eventMatched===true).length,
    modelRows:integrated.researchRows,thresholdFreezes:integrated.events.map(e=>e.thresholdFreeze).filter(Boolean),nativeCorroboration:integrated.events.map(e=>e.nativeCorroboration).filter(Boolean),originalPlatformVerified:false,modelApproved:false,calibrated:false});
  }catch{out.push({source:"The Odds API",sport:"NBA",lane:lane==="odds-dfs-scheduled"?"scheduled":"manual",status:"source_or_model_receipt_unverified"});}
 }
 return out;
}
// Source-local movement only. All inputs come from verified immutable archive readers.
// Neither a missing ID nor the final observed snapshot certifies removal or a true close.
function movementRows(x,cutoff){
 const text=v=>typeof v==="string"&&v.length>0;
 const map=new Map();
 for(const row of x.d.rows){
  let id,scope,line,tier,sides,multipliers,start;
  if(x.platform==="PrizePicks"){
   const p=Object.fromEntries(COLUMNS.map((k,i)=>[k,row[i]]));
   if(p.status!=="pre_game"||p.inGame===true||p.isLive===true||p.combo===true||![p.projectionId,p.providerPlayerId,p.providerGameId,p.market,p.period,p.tier,p.offeredWagerTypes].every(text))continue;
   id=p.projectionId;start=p.eventStartsAt;line=p.line;tier=p.tier;
   scope=JSON.stringify([p.providerPlayerId,p.providerGameId,p.market,p.period,dt(start),p.eventType??null,p.groupKey??null]);
   sides=p.offeredWagerTypes;multipliers=null;
  }else{
   const n=row.native;
   if(!n||!row.scope||![row.offerId,row.providerPlayerId,row.providerEventId,n.sourceMarket,n.lineType].every(text)||!Array.isArray(n.sides)||!n.sides.length||!n.sides.every(s=>text(s.id)&&["higher","lower"].includes(s.side)&&Number.isFinite(s.payoutMultiplier)&&s.payoutMultiplier>0)||new Set(n.sides.map(s=>s.side)).size!==n.sides.length)continue;
   id=row.offerId;start=n.startAt;line=n.threshold;tier=n.lineType;
   scope=JSON.stringify([row.providerPlayerId,row.providerEventId,n.sourceMarket,n.displayMarket??null,row.scope,dt(start)]);
   sides=JSON.stringify(n.sides.map(s=>[s.side,s.id]).sort((a,b)=>a[0].localeCompare(b[0])));
   multipliers=JSON.stringify(n.sides.map(s=>[s.side,s.payoutMultiplier]).sort((a,b)=>a[0].localeCompare(b[0])));
  }
  if(!Number.isFinite(line)||!(dt(start)>cutoff))continue;
  if(map.has(id))throw Error("duplicate_movement_id");
  map.set(id,{scope,line,tier,sides,multipliers});
 }
 return map;
}
function archiveMovement(inputs,at){
 const groups=new Map(),out=[];
 for(const x of inputs){
  if(!x.r||!x.d||!Array.isArray(x.d.rows)||!platforms.includes(x.platform)||!sports.includes(x.sport)||!hash(x.r.sha256)||!Number.isFinite(dt(x.r.observedAt))||!(dt(x.r.observedAt)<=dt(x.r.readbackAt)&&dt(x.r.readbackAt)<=dt(at))||clockDate(x.r.observedAt)!==clockDate(at))continue;
  if(x.d.source!==(x.platform==="PrizePicks"?partner:ud))continue;
  const k=x.platform+"/"+x.sport;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(x);
 }
 for(const v of groups.values()){
  const byTime=new Map();
  for(const x of v){const t=dt(x.r.observedAt);if(!byTime.has(t))byTime.set(t,new Map());byTime.get(t).set(x.r.sha256,x);}
  // Ambiguous same-time snapshots cannot provide a movement baseline.
  const ordered=[...byTime.entries()].filter(([,g])=>g.size===1).sort((a,b)=>a[0]-b[0]).map(([,g])=>[...g.values()][0]);
  if(ordered.length<2)continue;
  const first=ordered[0],last=ordered.at(-1),cutoff=dt(last.r.observedAt);
  if(first.r.sha256===last.r.sha256)continue;
  try{
   const a=movementRows(first,cutoff),b=movementRows(last,cutoff);
   const c={earlierRows:a.size,laterRows:b.size,comparable:0,scopeConflicts:0,earlierOnlyUnverified:0,laterOnlyObserved:0,lineChanged:0,tierChanged:0,sideChanged:0,multiplierChanged:0};
   for(const [id,p] of a){
    const q=b.get(id);if(!q){c.earlierOnlyUnverified++;continue;}
    if(p.scope!==q.scope){c.scopeConflicts++;continue;}
    c.comparable++;if(p.line!==q.line)c.lineChanged++;if(p.tier!==q.tier)c.tierChanged++;if(p.sides!==q.sides)c.sideChanged++;
    // Do not classify a side-set change as a payout change.
    if(p.multipliers!==null&&q.multipliers!==null&&p.sides===q.sides&&p.multipliers!==q.multipliers)c.multiplierChanged++;
   }
   for(const id of b.keys())if(!a.has(id))c.laterOnlyObserved++;
   out.push({platform:first.platform,sport:first.sport,earlierObservedAt:first.r.observedAt,laterObservedAt:last.r.observedAt,earlierDigest:first.r.sha256,laterDigest:last.r.sha256,comparison:"first_and_last_observed_same_day",counts:c,originalPlatformVerified:false,trueCloseVerified:false,removalsVerified:false});
  }catch{/* unverified comparison remains absent */}
 }
 return out;
}
async function run(a,{at=new Date().toISOString(),revision=process.env.GITHUB_SHA,manualRun=null,priorRuns=[],load=discover,evalScope=evaluate,loadOdds=oddsEvidence}={}){
 if(!Number.isFinite(dt(at))||! /^[a-f0-9]{40}$/.test(revision??"")||manualRun!==null&&!/^\d+$/.test(manualRun))throw Error("clock_or_revision");
 const inputs=await load(a,clockDate(at),at,manualRun,priorRuns),results=[],named=[],restricted=[],seen=new Set();
 for(const x of inputs){
  if(!x.r){results.push({platform:x.platform??null,sport:x.sport??null,status:x.status});continue;}
  const k=[x.platform,x.sport,x.r.sha256].join("/");
  if(seen.has(k))continue;seen.add(k);
  try{const v=await evalScope(a,x,at,revision);results.push(v.result);named.push(...v.named);restricted.push(...(v.restricted??[]));}
  catch{results.push({platform:x.platform,sport:x.sport,status:"model_or_archive_unverified",archivedRows:x.r.count});}
 }
 const oddsResearch=await loadOdds(a,clockDate(at),at,[...new Set([manualRun,...priorRuns].filter(x=>/^\d+$/.test(x??"")))].slice(0,4));
 const coverage=platforms.flatMap(platform=>sports.map(sport=>({platform,sport,status:results.some(x=>x.platform===platform&&x.sport===sport&&x.status==="evaluated")?"research_evaluated":results.some(x=>x.platform===platform&&x.sport===sport)?"unverified_or_unavailable":"no_verified_capture"})));
 // Bounded derived historical view, never a current recommendation list.
 const latest=new Map();for(const row of named){const k=row.sport;latest.set(k,Math.max(latest.get(k)??0,dt(row.observedAt)));}
 const publicRows=named.filter(row=>dt(row.observedAt)===latest.get(row.sport));
 const report={kind:"public_multisport_board_model_research_v1",generatedAt:at,revision,results,coverage,rows:publicRows,oddsResearch,movement:archiveMovement(inputs,at),
  ownerApprovedDerivedPartnerPublication:true,externalPredictionFallback:false,researchOnly:true,modelApproved:false,
  originalPlatformVerified:false,calibrated:false,prospectiveFreeze:false,rawRowsPublished:0,paidRequests:0,providerRequests:0,privateRepoUsed:false};
 // Non-enumerable: never serialized into the public report.
 const latestU=new Map();for(const row of restricted)latestU.set(row.sport,Math.max(latestU.get(row.sport)??0,dt(row.observedAt)));
 Object.defineProperty(report,"restrictedUnderdogRows",{value:restricted.filter(row=>dt(row.observedAt)===latestU.get(row.sport)),enumerable:false});
 return report;
}
// Recovery seed for the verified Dec 3 15:48 Pacific manual capture that an older report overwrote.
// Only a candidate pointer: manualScopes still verifies the actual immutable claim, receipt, digest and clocks.
function recoveredManualRuns(at){
 const day=clockDate(at);
 if(day==="2026-12-03")return ["47230642405"];
 // Dec 4 receipt was emitted at 06:09:45 UTC Dec 5; do not discover it in earlier same-day as-of replay.
 if(day==="2026-12-04"&&dt(at)>=dt("2026-12-05T06:09:45.283Z"))return ["47487386169"];
 return [];
}
function previousManualRuns(file,at){
 try{const p=JSON.parse(fs.readFileSync(file,"utf8"));if(p.kind!=="public_multisport_board_model_research_v1"||dt(p.generatedAt)>dt(at)||clockDate(p.generatedAt)!==clockDate(at))return [];
 return [...new Set([...(p.results??[]),...(p.oddsResearch??[])].filter(x=>x.lane==="manual"&&x.observedAt&&Number.isFinite(dt(x.observedAt))&&clockDate(x.observedAt)===clockDate(at)&&/^\d+$/.test(x.sourceRun??"")).sort((a,b)=>dt(b.observedAt)-dt(a.observedAt)).map(x=>String(x.sourceRun)))].slice(0,4);
 }catch{return [];}
}
// Compact serialization preserves every validated derived row under the publisher byte budget.
function serializePublicReport(r){return JSON.stringify(r)+"\n";}
if(require.main===module)run(archiveFrom(process.env),{manualRun:process.env.INTAKE_MANUAL_RUN||null,priorRuns:[...new Set([process.env.INTAKE_ODDS_RUN,...recoveredManualRuns(new Date().toISOString()),...previousManualRuns(process.argv[2],new Date().toISOString())].filter(Boolean))]}).then(r=>{
 // Line history: carry forward from the previously published report (read before it is overwritten).
 try{const p=JSON.parse(fs.readFileSync(process.argv[2],"utf8"));if(p.kind==="public_multisport_board_model_research_v1")r.rows=require("../src/board-line-movement.cjs").withMovement(r.rows,p.rows);}catch{}
 fs.writeFileSync(process.argv[2],serializePublicReport(r));
 // Restricted rows go only to a path outside the repository (the runner's temporary directory).
 const rp=process.env.UNDERDOG_RESTRICTED_ROWS;
 if(rp&&!require("node:path").resolve(rp).startsWith(require("node:path").resolve(".")+require("node:path").sep))fs.writeFileSync(rp,JSON.stringify({generatedAt:r.generatedAt,rows:r.restrictedUnderdogRows??[]}));
 console.log(JSON.stringify({kind:r.kind,coverage:r.coverage,results:r.results,derivedPlayerRows:r.rows.length,oddsResearch:r.oddsResearch,paidRequests:0,rawRowsPublished:0}));
}).catch(()=>{console.error("Multisport archive intake failed closed");process.exitCode=1;});
module.exports={restrictedUnderdogRows,archiveMovement,serializePublicReport,manualScopes,nativeScheduled,discover,evaluate,namedPartnerRows,run,checkBoard,previousManualRuns,oddsEvidence,recoveredManualRuns,laterIdentityDiagnostics,eventClockDiagnostics};
