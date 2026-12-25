"use strict";
// A distinct owner-authorized research-only lane. No authorization is derived
// from an incomplete proof, and the complete-context boundary is unchanged.
const {createHash}=require("node:crypto");
const full=require("./discord-full-context-gate.cjs");
const {splitVerifiedAlternateSides}=require("./archived-tier-threshold-research.cjs");
const H=x=>createHash("sha256").update(x).digest("hex"),digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const dt=x=>typeof x==="string"?Date.parse(x):NaN,M=60000,SPORTS=["NBA","NHL","NFL"],TIERS=["goblin","standard"];
const REV="independent_all_tier_context_archive_v1",MODEL="archived-tier-threshold-distribution-v1",SOURCE="partner-api.prizepicks.com";
const LABEL="INCOMPLETE CONTEXT — research only, not a recommendation";
const safe=x=>typeof x==="string"&&x.length>0&&x.length<=100&&!/[\x00-\x1f<>@`]/.test(x);
const code=x=>typeof x==="string"&&/^[A-Z0-9]{2,5}$/.test(x);
const id=x=>typeof x==="string"&&x.length>0&&x.length<=256;
// Use the same explicit, league-specific team aliases as the independent
// event/roster resolver. No fuzzy names or cross-league code equivalences.
const {teamIdentityKey}=require("../assets/current-prop-research.js");
const canon=(sport,x)=>code(x)?teamIdentityKey(sport,x):null;
const clean=x=>x.replace(/[_*~|\\]/g," ");
// Hoist immutable formatters: a large fresh board invokes these for every candidate and prior post.
const dayFormat=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}),timeFormat=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"numeric",minute:"2-digit"});
const day=t=>dayFormat.format(new Date(t));
const nativeKey=(r)=>JSON.stringify([r.player,r.market,r.line,dt(r.gameStartAt)]);
const proofKey=(o,r)=>JSON.stringify([String(o.offerId),r.tier,r.side,r.market,r.line,dt(r.gameStartAt)]);
const validMass=p=>p&&["higher","lower","tie"].every(k=>Number.isFinite(p[k])&&p[k]>=0&&p[k]<=1)&&Math.abs(p.higher+p.lower+p.tie-1)<1e-8;
const adverse=new Set(["out","doubtful","questionable","conflict","conflicting","inactive","injured","scratched","unavailable"]);
const validAvailability=new Set(["unknown","available","active","probable"]);
const candId=(q)=>H(JSON.stringify(["pending-context-candidate-v1","PrizePicks",q.sport,q.offerId,q.providerPlayerId,q.providerEventId,q.playerId,q.eventId,q.tier,q.side,q.market,q.line,q.startAt]));
const postKey=m=>JSON.stringify([m.sport,String(m.offerId),m.tier??"goblin",m.market,m.line,m.side,dt(m.gameStartAt)]);
const familyKey=m=>JSON.stringify([m.sport,m.playerId,m.eventId,m.tier??"goblin",m.market,m.line,m.side,dt(m.gameStartAt)]);
const displayKey=m=>JSON.stringify([m.sport,m.player,m.team,m.opponent,m.tier??"goblin",m.market,m.line,m.side,dt(m.gameStartAt)]);
function candidate(r,o,p,snap,manifestDigest,now){
 const hold=reason=>({hold:reason});
 // Neither aggregate holds nor fabricated public display rows can enter this lane.
 if(!digest(manifestDigest)||!p||p.sourceDigest!==r.sourceDigest||p.observedAt!==r.observedAt||p.packetDigest!==snap.packetDigest||!digest(p.packetDigest))return hold("context_packet_unverified");
 const q=p.rows.get(proofKey(o,r)),c=q?.archivedContextShadow,h=c?.history;
 const start=dt(r.gameStartAt),obs=dt(r.observedAt);
 // Preserve the aggregate hold and every admission predicate. Differentiate
 // the first failed stage by fixed, counts-only reason, not by player or ID.
 const identityHold=detail=>({...hold("exact_identity_scope_or_clock_unverified"),detail});
 if(!q)return identityHold("proof_row_missing");
 if(q.platform!=="PrizePicks"||q.sport!==r.sport||q.tier!==r.tier||q.side!==r.side||q.market!==r.market||q.line!==r.line||
  q.period!=="full_game"||dt(q.startAt)!==start||q.researchAsOf!==r.observedAt||q.model!==MODEL||q.modelCalibrated!==false)
  return identityHold("exact_scope_or_model_mismatch");
 if(q.offerId!==o.offerId||q.providerPlayerId!==o.providerPlayerId||q.providerEventId!==o.providerEventId||
  ![q.playerId,q.eventId,q.offerId,q.providerPlayerId,q.providerEventId].every(id))return identityHold("exact_native_identity_mismatch");
 const team=canon(r.sport,r.team),opp=canon(r.sport,r.opponent);
 if(!team||!opp||team===opp||canon(r.sport,q.team)!==team||canon(r.sport,q.opponent)!==opp||canon(r.sport,o.identity.team)!==team||canon(r.sport,o.identity.opponent)!==opp)
  return identityHold("exact_team_opponent_mismatch");
 if(!Array.isArray(q.sides)||!q.sides.includes(r.side))return identityHold("offered_side_unverified");
 if(!(obs<=now))return identityHold("observation_future_or_invalid");
 if(!(now-obs<30*M))return identityHold("observation_expired");
 if(!(start>now+15*M))return identityHold("pregame_cutoff_or_invalid");
 if(day(start)!==day(now))return identityHold("different_pacific_game_date");
 if(c?.revision!==REV||c.status!=="paper_challenger"||c.archivalOnly!==true||c.knownThrough!==r.observedAt||c.approved!==false||
  !validMass(c.probability)||!digest(h?.historyDigest)||!Number.isSafeInteger(h?.last20?.n)||h.last20.n<7||
  Math.abs(c.probability[r.side.toLowerCase()]-r.contextResearch?.score)>0.000001||
  r.contextResearch?.status!=="paper_challenger"||!Number.isFinite(r.contextResearch?.score))return hold("research_score_unverified");
 // An unconfirmed goalie is not an ordinary missing optional factor.
 if(r.sport==="NHL"&&r.market==="saves"&&!c.verifiedSpecialists?.some(x=>x.name==="positionShadow"&&x.digests?.length&&x.digests.every(digest)))return hold("goalie_starter_unverified");
 if([r.contextResearch.availability,c.availability?.status].some(x=>adverse.has(x))||
  !validAvailability.has(c.availability?.status??"unknown")||q.lineupConditionedShadow?.status==="withheld_player_availability"||
  q.nflWatchlistContext?.checks?.player_participation==="conflict"||q.nflWatchlistContext?.checks?.injury_status==="conflict")return hold("adverse_or_conflicting_availability");
 const a=full.assess(q,r.observedAt);
 const missing=[...new Set(a.missing)].sort();
 if(!missing.every(x=>/^[a-z_]{1,80}$/.test(x)))return hold("context_reasons_unverified");
 const participation=a.checks.positive_participation?"verified":"unconfirmed";
 const status=a.status==="complete"?"complete":"pending";
 const candidateId=candId(q);
 const revision=H(JSON.stringify([candidateId,status,missing,participation]));
 return {candidateId,revision,status,missing,checks:a.checks,participation,score:c.probability[r.side.toLowerCase()],model:REV,
  manifestDigest,packetDigest:p.packetDigest,historyDigest:h.historyDigest,sourceDigest:r.sourceDigest,observedAt:r.observedAt,platform:"PrizePicks",source:SOURCE,
  validUntil:Math.min(obs+30*M,start-15*M),offerId:q.offerId,providerPlayerId:q.providerPlayerId,providerEventId:q.providerEventId,playerId:q.playerId,eventId:q.eventId,
  sport:r.sport,tier:r.tier,side:r.side,market:r.market,line:r.line,player:r.player,team:r.team,opponent:r.opponent,gameStartAt:r.gameStartAt};
}
function collect(fresh,proofs,now,convert){
 const report=fresh?.report,rows=[],stats={eligible:0,pending:0,complete:0,excluded:{},bySportTier:{},identityScopeClockDetails:{}};
 const miss=k=>stats.excluded[k]=(stats.excluded[k]??0)+1;
 if(fresh?.status!=="fresh_evaluated"||!digest(fresh.manifestDigest)||report?.kind!=="public_multisport_board_model_research_v1"||
   report.ownerApprovedDerivedPartnerPublication!==true||report.rawRowsPublished!==0||report.researchOnly!==true||report.modelApproved!==false||
   report.calibrated!==false||!(dt(report.generatedAt)<=now)||!Array.isArray(report.rows)||!Array.isArray(report.results)||!Array.isArray(fresh.inputs))return {rows,stats:{...stats,status:"fresh_contract_unverified"}};
 const seen=new Map();
 for(const sport of SPORTS){
  const ins=fresh.inputs.filter(x=>x.platform==="PrizePicks"&&x.sport===sport&&x.lane==="early_line_watchlist"&&x.d?.source===SOURCE);
  if(ins.length!==1){miss("current_scope_unverified");continue;}
  const x=ins[0],snaps=report.results.filter(s=>s.platform==="PrizePicks"&&s.sport===sport&&s.source===SOURCE&&s.status==="evaluated"&&s.sourceDigest===x.r.sha256&&s.observedAt===x.r.observedAt&&s.identityDiagnostics?.localStatus==="verified"&&s.identityDiagnostics?.archiveStatus==="verified");
  if(snaps.length!==1||!digest(x.r.sha256)||!(dt(x.r.observedAt)<=dt(x.r.readbackAt)&&dt(x.r.readbackAt)<=dt(report.generatedAt)&&dt(report.generatedAt)<=now)||!Array.isArray(x.d.rows)){miss("identity_or_source_unverified");continue;}
  const snap=snaps[0],p=proofs.get("PrizePicks|"+sport),offers=new Map();
  for(const o of convert(sport,x.d.rows,snap.observedAt,{allTiers:true})){
   if(!o?.identity||!id(o.offerId)||o.period!=="full_game"||!Array.isArray(o.sides))continue;
   for(const v of splitVerifiedAlternateSides({...o,sport,platform:"PrizePicks"},snap.observedAt)??[o]){
    if(!TIERS.includes(v.tier))continue;
    for(const side of v.sides){
     if(!["Higher","Lower"].includes(side)||v.tier==="goblin"&&side==="Lower"&&v.boardTier!=="demon")continue;
     const k=JSON.stringify([v.tier,side,nativeKey({player:o.identity.player,market:o.market,line:o.line,gameStartAt:o.identity.startAt})]);
     offers.set(k,offers.has(k)?null:v);
    }
   }
  }
  for(const r of report.rows){
   if(r.platform!=="PrizePicks"||r.source!==SOURCE||r.sport!==sport||!TIERS.includes(r.tier)||r.sourceDigest!==snap.sourceDigest||r.observedAt!==snap.observedAt||
    r.researchOnly!==true||r.notRecommendation!==true||r.calibrated!==false||r.model!==MODEL||!safe(r.player)||!safe(r.market)||!code(r.team)||!code(r.opponent)||
    r.team===r.opponent||!Number.isFinite(r.line)||!Number.isSafeInteger(r.line*2))continue;
   const o=offers.get(JSON.stringify([r.tier,r.side,nativeKey(r)]));
   if(!o){miss("original_offer_missing_or_ambiguous");continue;}
   const v=candidate(r,o,p,snap,fresh.manifestDigest,now);
   if(v.hold){
    miss(v.hold);
    if(v.detail){const group=sport+"."+r.tier,counts=stats.identityScopeClockDetails[group]??={};counts[v.detail]=(counts[v.detail]??0)+1;}
    continue;
   }
   seen.set(v.candidateId,seen.has(v.candidateId)?null:{...v,sourceReadbackAt:x.r.readbackAt,evaluatedBy:report.generatedAt});
  }
 }
 for(const v of seen.values()){
  if(!v){miss("duplicate_exact_candidate");continue;}
  rows.push(v);stats.eligible++;stats[v.status]++;const k=v.sport+"."+v.tier,a=stats.bySportTier[k]??={pending:0,complete:0};a[v.status]++;
 }
 rows.sort((a,b)=>a.candidateId.localeCompare(b.candidateId));
 return {rows,stats:{...stats,status:"evaluated"}};
}
function item(v){
 const m={tier:v.tier,offerId:v.offerId,sport:v.sport,sourceDigest:v.sourceDigest,observedAt:v.observedAt,player:v.player,team:v.team,opponent:v.opponent,market:v.market,line:v.line,side:v.side,gameStartAt:v.gameStartAt,score:v.score,researchContext:"incomplete",candidateId:v.candidateId,contextRevision:v.revision,playerId:v.playerId,eventId:v.eventId,providerPlayerId:v.providerPlayerId,providerEventId:v.providerEventId};
 const pacific=t=>day(t)+" at "+timeFormat.format(new Date(t))+" PT";
 const content="**"+LABEL+"**\nPrizePicks "+v.sport+" "+(v.tier==="goblin"?"Goblin":"Standard")+" · "+v.team+" vs "+v.opponent+" · "+pacific(v.gameStartAt)+"\n**"+clean(v.player)+" — "+v.side+" "+v.line+" "+clean(v.market)+"**\nMissing: "+v.missing.map(x=>x.replaceAll("_"," ")).join(", ")+".\nParticipation: "+v.participation+". Historical shadow ranking only; no calibrated probability or confidence claim. Partner receipt observed "+v.observedAt+". Receipt expires "+pacific(v.validUntil)+". Recheck availability before start.";
 return {id:H(JSON.stringify(["incomplete-context-research-v1",v.candidateId,v.revision])),dest:v.tier+"Watchlist",platform:"PrizePicks",deliveryType:"incompleteContextResearch",expiresAt:v.validUntil,content,members:[m]};
}
function dailyIds(posted,now){
 const ids=new Set();
 for(const m of posted??[]){
  if(!["incomplete","complete"].includes(m.researchContext))continue;
  const start=dt(m.gameStartAt);
  if(!Number.isFinite(start)||!digest(m.candidateId))throw Error("pending_context_daily_history_invalid");
  if(day(start)===day(now))ids.add(m.candidateId);
 }
 return ids;
}
function select(rows,posted,limit=Infinity,now=Date.now()){
 dailyIds(posted,now); // Preserve fail-closed validation of actual post history.
 limit=Math.max(0,limit);

 // One model/sport/tier cohort at a time; no scores compared across cohorts.
 // Within each cohort choose best eligible exact game; rotate cohorts by
 // approaching start clock, selecting distinct games before a second pass.
 const groups=new Map(),out=[],used=new Set(),usedMarket=new Set(),old=new Map();
 const marketKey=v=>JSON.stringify([v.sport,v.tier,v.playerId,v.eventId,v.market,v.line]);
 const urgent=v=>dt(v.gameStartAt)-now<=30*M?0:1;
 for(const m of posted??[]){for(const k of [postKey(m),displayKey(m),...(m.playerId&&m.eventId?[familyKey(m)]:[])]){const a=old.get(k)??[];a.push(m);old.set(k,a);}}
 for(const v of rows){
  if(v.status!=="pending")continue;
  // The exact history keys use candidate fields directly; render only admitted messages.
  const past=[...(old.get(postKey(v))??[]),...(old.get(familyKey(v))??[]),...(old.get(displayKey(v))??[])];
  if(past.some(x=>x.researchContext!=="incomplete"||x.contextRevision===v.revision||x.candidateId!==v.candidateId))continue;
  const k=v.sport+"|"+v.tier+"|"+v.model,a=groups.get(k)??[];a.push(v);groups.set(k,a);
 }
 for(const a of groups.values())a.sort((x,y)=>urgent(x)-urgent(y)||y.score-x.score||dt(x.gameStartAt)-dt(y.gameStartAt)||x.candidateId.localeCompare(y.candidateId));
 for(const distinct of [true,false]){
  // Within a pass used market/event sets only grow. Previously skipped prefixes
  // cannot become eligible; reset cursors for the second pass (game reuse).
  // Retain queue heads and splice order exactly, including skipped prefixes.
  const cursors=new Map();
  let progress=true;while(progress&&out.length<limit){
   progress=false;
   const queues=[...groups.values()].filter(a=>a.length).sort((a,b)=>dt(a[0].gameStartAt)-dt(b[0].gameStartAt)||a[0].candidateId.localeCompare(b[0].candidateId));
   for(const a of queues){
    let i=cursors.get(a)??0;
    while(i<a.length&&(usedMarket.has(marketKey(a[i]))||(distinct&&used.has(a[i].sport+"|"+a[i].eventId))))i++;
    cursors.set(a,i);if(i===a.length)continue;
    const [v]=a.splice(i,1);out.push(v);used.add(v.sport+"|"+v.eventId);usedMarket.add(marketKey(v));progress=true;if(out.length===limit)break;
   }
  }
 }
 return out;
}
// Historical daily admission objects are retained, but no longer gate delivery.

// Direct retrieval reuses the exact immutable candidate manifest, not Discord
// posts or stale morning snapshots. The locator contains no raw offer rows.
const directPrefix=date=>"morning/early-line-v1/pending-context-v1/"+date+"/";
const DIRECT_REVISIONS=32;
const directKey=(date,manifest,i)=>directPrefix(date)+"read-index/"+manifest+"/"+i+".json";
function decodeLocator(raw,date,manifest,i){
 if(!Buffer.isBuffer(raw)||raw.length>2048)return null;
 try{const x=JSON.parse(raw);
  return x?.kind==="restricted_current_goblin_locator_v2"&&x.date===date&&x.manifestDigest===manifest&&x.index===i&&digest(x.ledgerDigest)?x:null;
 }catch{return null;}
}
// A new evaluation of the SAME board may resolve or invalidate context.
// Read the latest contiguous revision, never fall back past a corrupt or
// exhausted index. The existing workflow serializes the writer.
async function latestLocator(a,date,manifest){
 let pointer=null;
 for(let i=0;i<DIRECT_REVISIONS;i++){
  const raw=await a.read(directKey(date,manifest,i),{missingOk:true});
  if(raw==null)return {pointer,next:i};
  pointer=decodeLocator(raw,date,manifest,i);
  if(!pointer)return null;
 }
 return null;
}
async function indexDirect(a,date,manifest,ledgerDigest){
 const old=await latestLocator(a,date,manifest);
 if(!old)return "locator_unverified";
 if(old.pointer?.ledgerDigest===ledgerDigest)return "locator_readback_verified";
 const i=old.next,k=directKey(date,manifest,i);
 const bytes=Buffer.from(JSON.stringify({kind:"restricted_current_goblin_locator_v2",date,manifestDigest:manifest,index:i,ledgerDigest})+"\n");
 await a.putIfAbsent(k,bytes);
 const got=await a.read(k,{missingOk:true});
 return Buffer.isBuffer(got)&&got.equals(bytes)&&i<DIRECT_REVISIONS-1?"locator_readback_verified":"locator_unverified";
}
function directEligible(v,fresh,now){
 if(!v||v.platform!=="PrizePicks"||v.source!==SOURCE||v.tier!=="goblin"||!SPORTS.includes(v.sport)||
  !["pending","complete"].includes(v.status)||v.model!==REV||!digest(v.candidateId)||!digest(v.revision)||
  v.manifestDigest!==fresh.manifestDigest||![v.packetDigest,v.historyDigest,v.sourceDigest].every(digest)||
  !["Higher","Lower"].includes(v.side)||!safe(v.player)||!safe(v.market)||!code(v.team)||!code(v.opponent)||v.team===v.opponent||
  !Number.isFinite(v.line)||!Number.isSafeInteger(v.line*2)||!Number.isFinite(v.score)||v.score<0||v.score>1||
  ![v.offerId,v.providerPlayerId,v.providerEventId,v.playerId,v.eventId].every(id)||
  !Array.isArray(v.missing)||v.missing.length>40||!v.missing.every(x=>typeof x==="string"&&/^[a-z_]{1,80}$/.test(x))||
  !["verified","unconfirmed"].includes(v.participation)||v.status==="complete"&&(v.missing.length||v.participation!=="verified")||
  H(JSON.stringify([v.candidateId,v.status,v.missing,v.participation]))!==v.revision)return false;
 const obs=dt(v.observedAt),start=dt(v.gameStartAt),read=dt(v.sourceReadbackAt),evaluated=dt(v.evaluatedBy);
 return obs<=read&&read<=evaluated&&evaluated<=now&&now-obs<30*M&&start>now+15*M&&day(start)===day(now)&&
  v.validUntil===Math.min(obs+30*M,start-15*M)&&now<v.validUntil&&
  fresh.inputs.some(x=>x.platform==="PrizePicks"&&x.sport===v.sport&&x.r.sha256===v.sourceDigest&&x.r.observedAt===v.observedAt&&x.r.readbackAt===v.sourceReadbackAt);
}
function rankDirect(rows,now){
 // No cross-sport comparison of uncalibrated scores. Complete-context
 // research first, then approaching cutoff and within-sport shadow score.
 const g=new Map(),used=new Set(),out=[];
 const urgent=v=>dt(v.gameStartAt)-now<=30*M?0:1;
 for(const v of rows){const k=v.sport+"|"+v.status,a=g.get(k)??[];a.push(v);g.set(k,a);}
 for(const a of g.values())a.sort((x,y)=>urgent(x)-urgent(y)||y.score-x.score||dt(x.gameStartAt)-dt(y.gameStartAt)||x.candidateId.localeCompare(y.candidateId));
 for(const status of ["complete","pending"]){
  let progress=true;
  while(progress&&out.length<6){
   progress=false;
   const groups=[...g.entries()].filter(([k,a])=>k.endsWith("|"+status)&&a.length).map(([,a])=>a).sort((a,b)=>dt(a[0].gameStartAt)-dt(b[0].gameStartAt)||a[0].candidateId.localeCompare(b[0].candidateId));
   for(const a of groups){const i=a.findIndex(v=>!used.has(v.sport+"|"+v.eventId));if(i<0)continue;
    const [v]=a.splice(i,1);out.push(v);used.add(v.sport+"|"+v.eventId);progress=true;if(out.length===6)break;}
  }
 }
 return out;
}
// An explicit user-requested matchup is a research list, not a correlated
// lineup or a qualification override. Keep the default distinct-game reader.
function parseDirectMatchup(value){
 if(value==="")return null;
 const m=typeof value==="string"&&/^(NBA|NHL|NFL):([A-Z0-9]{2,5}):([A-Z0-9]{2,5})$/.exec(value);
 if(!m||canon(m[1],m[2])===canon(m[1],m[3]))return false;
 return {sport:m[1],teams:[canon(m[1],m[2]),canon(m[1],m[3])].sort()};
}
function matchupRows(rows,matchup){
 const matched=rows.filter(v=>v.sport===matchup.sport&&[canon(v.sport,v.team),canon(v.sport,v.opponent)].sort().join("|")===matchup.teams.join("|"));
 // Never combine two same-day games or conflicting starts into one matchup.
 const events=new Set(matched.map(v=>JSON.stringify([v.eventId,v.gameStartAt])));
 if(events.size>1)return {status:"current_matchup_ambiguous",rows:[]};
 return {status:matched.length?"current_research_available":"no_current_eligible_goblins_for_matchup",rows:matched};
}
function rankMatchup(rows){
 const sorted=[...rows].sort((a,b)=>(a.status==="complete"?0:1)-(b.status==="complete"?0:1)||b.score-a.score||a.candidateId.localeCompare(b.candidateId));
 const used=new Set(),out=[];
 for(const v of sorted){
  // Multiple alternate thresholds for the same player/market are not six
  // independent research props. Retain the highest-ranked eligible variant.
  const key=JSON.stringify([v.playerId,v.market]);
  if(used.has(key))continue;
  used.add(key);out.push(v);if(out.length===6)break;
 }
 return out;
}
async function readDirectGoblins(a,{load,clock=Date.now,matchup=""}={}){
 const empty=(status,now,scope={})=>({kind:"current_goblin_derived_research_v1",status,asOf:new Date(now).toISOString(),date:day(now),
  source:SOURCE,sourceScope:"partner_pregame_single_player_subset",originalAppVerified:false,
  researchOnly:true,notRecommendation:true,calibrated:false,qualified:false,rawRowsPublished:0,paidRequests:0,scope,entries:[]});
 const started=clock();
 try{
  const requested=parseDirectMatchup(matchup);
  if(requested===false)return empty("current_matchup_invalid",started);
  if(typeof load!=="function")return empty("current_reader_unconfigured",started);
  const fresh=await load(a,new Date(started).toISOString());
  if(fresh.status!=="manifest_verified"||!digest(fresh.manifestDigest)||!Array.isArray(fresh.inputs))return empty("current_board_unverified",started,fresh.states??{});
  const date=day(started),pointer=(await latestLocator(a,date,fresh.manifestDigest))?.pointer;
  if(!pointer)return empty("current_board_not_scored_or_locator_unverified",started,fresh.states??{});
  const raw=await a.read(directPrefix(date)+pointer.ledgerDigest+".json",{missingOk:true});
  if(!Buffer.isBuffer(raw)||raw.length>32*1024*1024||H(raw)!==pointer.ledgerDigest)return empty("candidate_readback_unverified",started,fresh.states??{});
  const ledger=JSON.parse(raw);
  if(ledger.kind!=="restricted_incomplete_context_candidates_v1"||ledger.manifestDigest!==fresh.manifestDigest||ledger.researchOnly!==true||
    ledger.approved!==false||ledger.calibrated!==false||!Array.isArray(ledger.rows)||ledger.rows.length>150000)return empty("candidate_contract_unverified",started,fresh.states??{});
  const latest=await load(a,new Date(clock()).toISOString());
  const confirmed=(await latestLocator(a,date,fresh.manifestDigest))?.pointer,now=clock();
  if(!confirmed||confirmed.index!==pointer.index||confirmed.ledgerDigest!==pointer.ledgerDigest)return empty("candidate_revision_superseded",now,latest.states??{});
  if(day(now)!==date||latest.status!=="manifest_verified"||latest.manifestDigest!==fresh.manifestDigest||!Array.isArray(latest.inputs))return empty("current_board_superseded",now,latest.states??{});
  const seen=new Map();
  for(const v of ledger.rows)if(directEligible(v,latest,now))seen.set(v.candidateId,seen.has(v.candidateId)?null:v);
  const rows=[...seen.values()].filter(Boolean),eligibleBySport=Object.fromEntries(SPORTS.map(s=>[s,rows.filter(v=>v.sport===s).length]));
  const matched=requested?matchupRows(rows,requested):null;
  const result=empty(matched?matched.status:rows.length?"current_research_available":"no_current_eligible_goblins",now,latest.states??{});
  const ranked=matched?rankMatchup(matched.rows):rankDirect(rows,now);
  return {...result,eligibleBySport,...(matched?{matchup:{sport:requested.sport,teams:requested.teams,eligible:matched.rows.length},sameGameResearch:true,correlatedLineupValidated:false}:{}),
   ranking:matched?"within_matchup_historical_shadow_only; distinct_player_markets; not_calibrated_confidence":"within_sport_historical_shadow_only; distinct_games; not_calibrated_confidence",entries:ranked.map((v,i)=>({
    rank:i+1,platform:"PrizePicks",sport:v.sport,tier:"goblin",player:v.player,team:v.team,opponent:v.opponent,market:v.market,line:v.line,side:v.side,
    gameStartAt:v.gameStartAt,observedAt:v.observedAt,validUntil:new Date(v.validUntil).toISOString(),context:v.status==="complete"?"complete_research":"incomplete_research",
    missing:v.missing,participation:v.participation,notice:"Research only; exact partner offer at observation, recheck app before use; no calibrated probability."
  }))};
 }catch{return empty("current_read_failed",clock());}
}

function boundary(){
 const admissions=new Map(),signature=x=>H(JSON.stringify([x.id,x.dest,x.platform,x.deliveryType,x.expiresAt,x.content,x.members]));
 return {
  async prepare(a,fresh,proofs,now,convert,posted,{load,clock=Date.now,protectedWindow=()=>true,limit=Infinity}={}){
   if(protectedWindow(clock())||!Array.isArray(posted)||typeof load!=="function")return {items:[],stats:{status:"protected_or_history_unverified"}};
   const {rows,stats}=collect(fresh,proofs,now,convert);
   if(fresh?.status!=="fresh_evaluated"||!digest(fresh.manifestDigest))return {items:[],stats};
   // A single restricted content-addressed manifest records the exact
   // candidate set (including unposted/pending and context-complete upgrades).
   // Snapshot/packet digests retain the actual evidence clocks.
   const latest=await load(a,new Date(clock()).toISOString());
   if(latest.status!=="manifest_verified"||latest.manifestDigest!==fresh.manifestDigest||protectedWindow(clock()))return {items:[],stats:{...stats,status:"snapshot_superseded"}};
   const bytes=Buffer.from(JSON.stringify({kind:"restricted_incomplete_context_candidates_v1",manifestDigest:fresh.manifestDigest,researchOnly:true,approved:false,calibrated:false,rows})+"\n");
   if(bytes.length>32*1024*1024)throw Error("pending_context_ledger_size");
   const d=H(bytes),key="morning/early-line-v1/pending-context-v1/"+day(now)+"/"+d+".json";
   await a.putIfAbsent(key,bytes);
   const got=await a.read(key,{missingOk:true});if(!Buffer.isBuffer(got)||!got.equals(bytes))throw Error("pending_context_ledger_readback");
   let directLocator="locator_unverified";
   try{if(!protectedWindow(clock())&&day(clock())===day(now))directLocator=await indexDirect(a,day(now),fresh.manifestDigest,d);}catch{/* Direct read failure must not suppress existing delivery. */}
   if(!rows.length)return {items:[],stats:{...stats,directLocator,readbackAt:new Date(clock()).toISOString()}};
   const items=[];
   for(const v of select(rows,posted,limit,now)){
    if(v.validUntil<=clock()||protectedWindow(clock())||day(clock())!==day(now))continue;
    const it=item(v);admissions.set(signature(it),{manifestDigest:fresh.manifestDigest,validUntil:v.validUntil,sport:v.sport,sourceDigest:v.sourceDigest,observedAt:v.observedAt,ledgerDigest:d});
    items.push(it);
   }
   return {items,stats:{...stats,status:"pending_context_ledger_readback_verified",selected:items.length,directLocator,dailyCapApplied:false,readbackAt:new Date(clock()).toISOString()}};
  },
  async allowed(a,it,now,{load,protectedWindow=()=>true}={}){
   const p=admissions.get(signature(it));
   if(!p||it.deliveryType!=="incompleteContextResearch"||p.validUntil<=now||protectedWindow(now)||typeof load!=="function")return false;
   try{const x=await load(a,new Date(now).toISOString());return x.status==="manifest_verified"&&x.manifestDigest===p.manifestDigest&&x.inputs.some(r=>r.sport===p.sport&&r.platform==="PrizePicks"&&r.r.sha256===p.sourceDigest&&r.r.observedAt===p.observedAt);}
   catch{return false;}
  }
 };
}
module.exports={collect,select,boundary,LABEL,readDirectGoblins};



