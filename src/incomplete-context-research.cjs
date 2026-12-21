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
const canon=x=>({JAC:"JAX",LA:"LAR",WSH:"WAS",AZ:"ARI"}[x]??x);
const clean=x=>x.replace(/[_*~|\\]/g," ");
const day=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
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
 if(!q||q.platform!=="PrizePicks"||q.sport!==r.sport||q.tier!==r.tier||q.side!==r.side||q.market!==r.market||q.line!==r.line||
  q.period!=="full_game"||dt(q.startAt)!==start||q.researchAsOf!==r.observedAt||q.model!==MODEL||q.modelCalibrated!==false||
  q.offerId!==o.offerId||q.providerPlayerId!==o.providerPlayerId||q.providerEventId!==o.providerEventId||
  ![q.playerId,q.eventId,q.offerId,q.providerPlayerId,q.providerEventId].every(id)||
  canon(q.team)!==canon(r.team)||canon(q.opponent)!==canon(r.opponent)||canon(o.identity.team)!==canon(r.team)||canon(o.identity.opponent)!==canon(r.opponent)||
  !Array.isArray(q.sides)||!q.sides.includes(r.side)||!(obs<=now&&now-obs<30*M&&start>now+15*M)||day(start)!==day(now))return hold("exact_identity_scope_or_clock_unverified");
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
 const report=fresh?.report,rows=[],stats={eligible:0,pending:0,complete:0,excluded:{},bySportTier:{}};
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
   if(v.hold){miss(v.hold);continue;}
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
 const time=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"numeric",minute:"2-digit"}).format(new Date(v.gameStartAt));
 const content="**"+LABEL+"**\nPrizePicks "+v.sport+" "+(v.tier==="goblin"?"Goblin":"Standard")+" · "+v.team+" vs "+v.opponent+" · "+time+" PT\n**"+clean(v.player)+" — "+v.side+" "+v.line+" "+clean(v.market)+"**\nMissing: "+v.missing.map(x=>x.replaceAll("_"," ")).join(", ")+".\nParticipation: "+v.participation+". Historical shadow ranking only; no calibrated probability or confidence claim. Partner receipt observed "+v.observedAt+". Recheck availability before start.";
 return {id:H(JSON.stringify(["incomplete-context-research-v1",v.candidateId,v.revision])),dest:v.tier+"Watchlist",platform:"PrizePicks",deliveryType:"incompleteContextResearch",expiresAt:v.validUntil,content,members:[m]};
}
const DAILY_LIMIT=6;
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
function select(rows,posted,limit=6,now=Date.now(),reserved=new Set()){
 const existing=dailyIds(posted,now);for(const id of reserved)existing.add(id);
 const selectedNew=new Set();
 limit=Math.max(0,Math.min(limit,DAILY_LIMIT));

 // One model/sport/tier cohort at a time; no scores compared across cohorts.
 // Within each cohort choose best eligible exact game; rotate cohorts by
 // approaching start clock, selecting distinct games before a second pass.
 const groups=new Map(),out=[],used=new Set(),usedMarket=new Set(),old=new Map();
 const marketKey=v=>JSON.stringify([v.sport,v.tier,v.playerId,v.eventId,v.market]);
 const urgent=v=>dt(v.gameStartAt)-now<=30*M?0:1;
 for(const m of posted??[]){for(const k of [postKey(m),displayKey(m),...(m.playerId&&m.eventId?[familyKey(m)]:[])]){const a=old.get(k)??[];a.push(m);old.set(k,a);}}
 for(const v of rows){
  if(v.status!=="pending")continue;
  const m=item(v).members[0],past=[...(old.get(postKey(m))??[]),...(old.get(familyKey(m))??[]),...(old.get(displayKey(m))??[])];
  if(past.some(x=>x.researchContext!=="incomplete"||x.contextRevision===v.revision||x.candidateId!==v.candidateId))continue;
  const k=v.sport+"|"+v.tier+"|"+v.model,a=groups.get(k)??[];a.push(v);groups.set(k,a);
 }
 for(const a of groups.values())a.sort((x,y)=>urgent(x)-urgent(y)||y.score-x.score||dt(x.gameStartAt)-dt(y.gameStartAt)||x.candidateId.localeCompare(y.candidateId));
 for(const distinct of [true,false]){
  let progress=true;while(progress&&out.length<limit){
   progress=false;
   const queues=[...groups.values()].filter(a=>a.length).sort((a,b)=>dt(a[0].gameStartAt)-dt(b[0].gameStartAt)||a[0].candidateId.localeCompare(b[0].candidateId));
   for(const a of queues){
    const i=a.findIndex(v=>(existing.has(v.candidateId)||existing.size+selectedNew.size<DAILY_LIMIT)&&!usedMarket.has(marketKey(v))&&(!distinct||!used.has(v.sport+"|"+v.eventId)));if(i<0)continue;
    const [v]=a.splice(i,1);if(!existing.has(v.candidateId))selectedNew.add(v.candidateId);out.push(v);used.add(v.sport+"|"+v.eventId);usedMarket.add(marketKey(v));progress=true;if(out.length===limit)break;
   }
  }
 }
 return out;
}
// Shared immutable per-Pacific-day admission slots, not delivery counters.
 // An ambiguous reservation consumes its slot for the day: it is never recycled.
 // Seed confirmed pre-deployment manifests first; a partial or conflicting
 // receipt fails closed rather than reopening capacity.
 async function dailyAdmission(a,posted,now,clock,protectedWindow){
 const date=day(now),prefix="morning/early-line-v1/pending-context-v1/"+date+"/daily-admission/";
 const known=dailyIds(posted,now),reserved=new Set(),slots=[];
 const bytesFor=id=>Buffer.from(JSON.stringify({kind:"restricted_incomplete_context_daily_admission_v1",date,candidateId:id})+"\n");
 function decode(b){
  if(!b)return null;
  if(!Buffer.isBuffer(b))throw Error("pending_context_daily_admission_invalid");
  const d=JSON.parse(b.toString("utf8"));
  if(!digest(d?.candidateId)||!bytesFor(d.candidateId).equals(b))throw Error("pending_context_daily_admission_invalid");
  return d.candidateId;
 }
 for(let i=0;i<DAILY_LIMIT;i++){
  const id=decode(await a.read(prefix+i+".json",{missingOk:true}));slots.push(id);
  if(id){if(reserved.has(id))throw Error("pending_context_daily_admission_duplicate");reserved.add(id);}
 }
 async function claim(id){
  if(reserved.has(id))return true;
  for(let i=0;i<DAILY_LIMIT;i++){
   if(slots[i])continue;
   if(protectedWindow(clock())||day(clock())!==date)return false;
   const key=prefix+i+".json",bytes=bytesFor(id);
   await a.putIfAbsent(key,bytes);
   const actual=decode(await a.read(key,{missingOk:true}));
   if(!actual)throw Error("pending_context_daily_admission_readback");
   if(reserved.has(actual))throw Error("pending_context_daily_admission_duplicate");
   slots[i]=actual;reserved.add(actual);
   if(actual===id)return true;
  }
  return false;
 }
 for(const id of [...known].sort())if(!reserved.has(id)&&!await claim(id))break;
 return {reserved,known,async admit(id){
  if(reserved.has(id)||known.has(id))return true;
  if(new Set([...known,...reserved]).size>=DAILY_LIMIT)return false;
  return claim(id);
 }};
}
function boundary(){
 const admissions=new Map(),signature=x=>H(JSON.stringify([x.id,x.dest,x.platform,x.deliveryType,x.expiresAt,x.content,x.members]));
 return {
  async prepare(a,fresh,proofs,now,convert,posted,{load,clock=Date.now,protectedWindow=()=>true,limit=6}={}){
   if(protectedWindow(clock())||!Array.isArray(posted)||typeof load!=="function")return {items:[],stats:{status:"protected_or_history_unverified"}};
   const {rows,stats}=collect(fresh,proofs,now,convert);
   if(!rows.length)return {items:[],stats};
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
   const items=[],daily=await dailyAdmission(a,posted,now,clock,protectedWindow);
   for(const v of select(rows,posted,limit,now,daily.reserved)){
    if(v.validUntil<=clock()||protectedWindow(clock())||!await daily.admit(v.candidateId))continue;
    const it=item(v);admissions.set(signature(it),{manifestDigest:fresh.manifestDigest,validUntil:v.validUntil,sport:v.sport,sourceDigest:v.sourceDigest,observedAt:v.observedAt,ledgerDigest:d});
    items.push(it);
   }
   return {items,stats:{...stats,status:"pending_context_ledger_readback_verified",selected:items.length,dailyAdmitted:new Set([...daily.known,...daily.reserved]).size,dailyRemaining:Math.max(0,DAILY_LIMIT-new Set([...daily.known,...daily.reserved]).size),readbackAt:new Date(clock()).toISOString()}};
  },
  async allowed(a,it,now,{load,protectedWindow=()=>true}={}){
   const p=admissions.get(signature(it));
   if(!p||it.deliveryType!=="incompleteContextResearch"||p.validUntil<=now||protectedWindow(now)||typeof load!=="function")return false;
   try{const x=await load(a,new Date(now).toISOString());return x.status==="manifest_verified"&&x.manifestDigest===p.manifestDigest&&x.inputs.some(r=>r.sport===p.sport&&r.platform==="PrizePicks"&&r.r.sha256===p.sourceDigest&&r.r.observedAt===p.observedAt);}
   catch{return false;}
  }
 };
}
module.exports={collect,select,boundary,LABEL};

