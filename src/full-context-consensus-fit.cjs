"use strict";
// Separate archive-only research fitter. It never reads a provider, alters
// the lineup score, writes a forecast or grants model qualification. A caller
// must collect these envelopes from actual immutable archive readbacks; the
// legacy retrospective packet alone cannot certify a prospective receipt.
const {createHash}=require("node:crypto");
const sha=b=>createHash("sha256").update(b).digest("hex");
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const commit=x=>typeof x==="string"&&/^[a-f0-9]{40}$/.test(x);
const dt=x=>typeof x==="string"&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN;
const slate=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"});
const day=x=>slate.format(new Date(x));
const KEY="lineup_conditioned_workload_research_v3", LEGACY="lineup_conditioned_workload_research_v2", T=60000;
const scoreModels=new Set([LEGACY,KEY]);
const admittedObservations=new WeakSet(),admittedGrades=new WeakSet(),admittedPairSets=new WeakSet();
const masses=["higher","lower","tie"];
const validMass=x=>!!x&&masses.every(k=>Number.isFinite(x[k])&&x[k]>=0&&x[k]<=1)&&Math.abs(masses.reduce((s,k)=>s+x[k],0)-1)<1e-8;
const sameMass=(a,b)=>validMass(a)&&validMass(b)&&masses.every(k=>Math.abs(a[k]-b[k])<1e-8);
const ident=x=>typeof x==="string"&&x.length>0;
const exact=(a,b)=>["sport","eventId","playerId","market"].every(k=>ident(a?.[k])&&a[k]===b?.[k])&&
 Number.isFinite(a.line)&&a.line===b.line&&dt(a.startAt)===dt(b.startAt);
const key=x=>JSON.stringify(x);
const group=x=>key([x.scoreRevision,x.scoreModelRevision??LEGACY,x.platform,x.sport,x.market,x.tier,x.side]);
const event=x=>key([x.sport,x.eventId]);
const occurrence=x=>key([x.platform,x.sport,x.offerId,x.observedAt,x.side]);
const sample=x=>key([x.platform,x.sport,x.eventId,x.playerId,x.market,x.period,x.line,x.tier,x.side]);
const idFields=["offerId","playerId","eventId","providerPlayerId","providerEventId","team","opponent","market"];
const allowedSource={PrizePicks:"partner-api.prizepicks.com",Underdog:"https://api.underdogfantasy.com/v1/over_under_lines"};
const parse=(bytes,digest,max)=>{if(!Buffer.isBuffer(bytes)||bytes.length>max||!hash(digest)||sha(bytes)!==digest)throw Error("consensus_fit_digest");return JSON.parse(bytes);};
// Receipt must be read from an immutable index and hash-verified by the
// archive adapter. Its readbackAt is set AFTER the comparison of packet bytes.
function observations(packetBytes,receiptBytes,receiptDigest){
 const r=parse(receiptBytes,receiptDigest,16384),p=parse(packetBytes,r.packetDigest,64*1024*1024);
 const scoreModelRevision=r.scoreModelRevision??LEGACY;
 const obs=dt(p.observedAt),source=dt(r.sourceReadbackAt),evaluated=dt(p.evaluatedAt),read=dt(r.readbackAt);
 if(r.kind!=="restricted_same_score_pregame_receipt_v1"||!Object.hasOwn(allowedSource,p.platform)||r.source!==allowedSource[p.platform]||
  r.sourceRights!=="internal_modeling_verified"||r.exactOriginalSourceVerified!==true||
  p.kind!=="restricted_multisport_board_model_v1"||!["NBA","NHL","NFL"].includes(p.sport)||
  r.sport!==p.sport||r.platform!==p.platform||!hash(p.sourceDigest)||r.sourceDigest!==p.sourceDigest||
  r.observedAt!==p.observedAt||r.evaluatedAt!==p.evaluatedAt||r.modelRevision!==p.revision||!commit(p.revision)||!hash(r.scoreRevision)||
  !(obs<=source&&source<=evaluated&&evaluated<=read&&read-obs<=30*T)||
  !scoreModels.has(scoreModelRevision)||p.calibrated!==false||!Array.isArray(p.rows)||p.rows.length>50000)throw Error("consensus_fit_packet_contract");
 const rows=[],rejected={};
 const reject=k=>rejected[k]=(rejected[k]??0)+1;
 for(const q of p.rows){
  if(q.sport!==p.sport||q.platform!==p.platform||!idFields.every(k=>ident(q[k]))||q.team===q.opponent||q.period!=="full_game"||
    !["standard","goblin"].includes(q.tier)||!["Higher","Lower"].includes(q.side)||!Array.isArray(q.sides)||!q.sides.includes(q.side)||
    (q.sideTiers&&q.sideTiers[q.side]!==q.tier)||!Number.isFinite(q.line)||!Number.isSafeInteger(q.line*2)||!(read<dt(q.startAt)-15*T)){
   reject("source_identity_tier_or_clock");continue;
  }
  const c=q.archivedContextShadow,x=q.lineupConditionedShadow;
  if(x?.revision!==scoreModelRevision||x.status!=="scored"||x.knownThrough!==p.observedAt||x.baselineAsOf!==p.observedAt||
    x.researchOnly!==true||x.approved!==false||x.calibrated!==false||!validMass(x.probability)||
    !sameMass(x.baseline,c?.probability)||c?.revision!=="independent_all_tier_context_archive_v1"||c.knownThrough!==p.observedAt||
    !hash(c.history?.historyDigest)){
   reject("same_score_missing");continue;
  }
  const s=q.fullContextSportsbook,quotes=s?.quotes;
  if(s?.kind!=="exact_line_two_sided_sportsbook_consensus_v1"||s.knownThrough!==p.observedAt||!exact(s,q)||
    !Array.isArray(quotes)||quotes.length<2||new Set(quotes.map(v=>v.book)).size!==quotes.length||
    !quotes.every(v=>ident(v.book)&&v.book.trim()===v.book&&hash(v.digest)&&dt(v.observedAt)<=obs&&obs-dt(v.observedAt)<=30*T&&
     [v.higherDecimal,v.lowerDecimal].every(n=>Number.isFinite(n)&&n>1))){
   reject("exact_quotes_missing");continue;
  }
  // Identical mean of per-book no-vig probabilities as the shipping gate.
  const pHigher=quotes.reduce((z,v)=>z+(1/v.higherDecimal)/(1/v.higherDecimal+1/v.lowerDecimal),0)/quotes.length;
  rows.push({...Object.fromEntries(idFields.map(k=>[k,q[k]])),platform:p.platform,sport:p.sport,market:q.market,period:q.period,
   side:q.side,tier:q.tier,line:q.line,startAt:q.startAt,observedAt:p.observedAt,readbackAt:r.readbackAt,
   scoreRevision:r.scoreRevision,scoreModelRevision,modelRevision:p.revision,packetDigest:r.packetDigest,receiptDigest,sourceDigest:p.sourceDigest,
   mass:x.probability,pHigher,quoteDigests:[...new Set(quotes.map(v=>v.digest))].sort()});
 }
 for(const x of rows){Object.freeze(x.mass);Object.freeze(x.quoteDigests);Object.freeze(x);admittedObservations.add(x);}
 return {rows,rejected};
}
// Exact official grades from a separate immutable grader receipt, not a board
// settlement or inferred DNP. Missing finals, voids and conflicts are distinct.
function finalRows(bytes,receiptBytes,receiptDigest,fitAt,{availableAt}={}){
 const r=parse(receiptBytes,receiptDigest,16384),p=parse(bytes,r.gradeDigest,64*1024*1024);
 if(r.kind!=="restricted_same_score_independent_grade_receipt_v1"||r.source!=="independent_official_final_archive"||
    p.kind!=="restricted_same_score_independent_grades_v1"||!commit(r.graderRevision)||r.graderRevision!==p.graderRevision||
    r.gradedAt!==p.gradedAt||!(dt(p.gradedAt)<=dt(r.readbackAt)&&dt(r.readbackAt)<=dt(fitAt))||
    (availableAt!==undefined&&!(dt(r.readbackAt)<=dt(availableAt)&&dt(availableAt)<=dt(fitAt)))||
    !Array.isArray(p.rows)||p.rows.length>50000)throw Error("consensus_fit_grade_contract");
 const rows=p.rows.filter(x=>x.officialFinal===true&&hash(x.finalDigest)&&hash(x.packetDigest)&&hash(x.receiptDigest)&&
  idFields.every(k=>ident(x[k]))&&x.period==="full_game"&&["Higher","Lower"].includes(x.side)&&
  ["standard","goblin"].includes(x.tier)&&Object.hasOwn(allowedSource,x.platform)&&Number.isFinite(x.line)&&Number.isSafeInteger(x.line*2)&&
  dt(x.observedAt)<dt(x.startAt)&&dt(x.startAt)<dt(x.officialFinalAt)&&
  dt(x.officialFinalAt)<=dt(x.finalReadbackAt)&&dt(x.finalReadbackAt)<=dt(p.gradedAt)&&
  (x.outcome==="void"||Number.isSafeInteger(x.actual)&&x.outcome===(x.actual>x.line?"higher":x.actual<x.line?"lower":"tie")))
 .map(x=>({...x,gradeReadbackAt:availableAt??r.readbackAt,gradeReceiptDigest:receiptDigest}));
 for(const x of rows){Object.freeze(x);admittedGrades.add(x);}return rows;
}
const signature=x=>key([sample(x),x.offerId,x.providerPlayerId,x.providerEventId,x.team,x.opponent,x.startAt,
 x.scoreRevision,x.scoreModelRevision??LEGACY,x.mass,x.pHigher]);
const binding=x=>key([occurrence(x),x.packetDigest,x.receiptDigest]);
const sameGrade=(x,g)=>sample(x)===sample(g)&&idFields.every(k=>x[k]===g[k])&&dt(x.startAt)===dt(g.startAt)&&
 x.observedAt===g.observedAt&&x.packetDigest===g.packetDigest&&x.receiptDigest===g.receiptDigest&&x.scoreRevision===g.scoreRevision&&(x.scoreModelRevision??LEGACY)===(g.scoreModelRevision??LEGACY);
function pair(rows,grades,fitAt){
 const f=dt(fitAt),by=new Map(),conflicts=new Set(),seen=new Map(),unique=new Map(),rejected={};
 const bump=k=>rejected[k]=(rejected[k]??0)+1;
 for(const x of rows){
  if(!(dt(x.readbackAt)<dt(x.startAt)-15*T&&dt(x.startAt)<f)){bump("not_pregame_or_not_final_yet");continue;}
  const k=occurrence(x),old=seen.get(k);
  if(old&&signature(old)!==signature(x))conflicts.add(k);
  // Exact replay is not another observation; retain all distinct receipt
  // bindings until independent grade join, then select one earliest pair.
  if(!old)seen.set(k,x);
  unique.set(binding(x),x);
 }
 for(const g of grades){
  const k=binding(g),old=by.get(k);
  if(old?.conflict)continue;
  if(old&&(old.outcome!==g.outcome||old.actual!==g.actual||!sameGrade(old,g)))by.set(k,{conflict:true});
  else if(!old||dt(g.gradeReadbackAt)<dt(old.gradeReadbackAt))by.set(k,g);
 }
 const pairs=new Map(),terminalByStat=new Map(),terminalConflict=new Set();
 for(const g of grades){
  const k=key([g.sport,g.eventId,g.playerId,g.market,g.period]),old=terminalByStat.get(k);
  if(old&&(old.actual!==g.actual||(old.outcome==="void")!==(g.outcome==="void")||dt(old.startAt)!==dt(g.startAt)))terminalConflict.add(k);
  else if(!old)terminalByStat.set(k,g);
 }
 for(const x of unique.values()){
  if(conflicts.has(occurrence(x))||terminalConflict.has(key([x.sport,x.eventId,x.playerId,x.market,x.period]))){bump("conflicted_identity_or_final");continue;}
  const g=by.get(binding(x));
  if(!g){bump("missing_grade");continue;}
  if(g.conflict||!sameGrade(x,g)){bump("grade_identity_conflict");continue;}
  if(!(dt(x.readbackAt)<dt(x.startAt)&&dt(x.startAt)<dt(g.officialFinalAt)&&dt(g.gradeReadbackAt)<=f)){bump("grade_clock");continue;}
  if(g.outcome==="void"){bump("void");continue;}
  const k=key([x.scoreRevision,sample(x)]),old=pairs.get(k),row={...x,actual:g.actual,outcome:g.outcome,
    finalAt:g.officialFinalAt,gradeReadbackAt:g.gradeReadbackAt,finalReadbackAt:g.finalReadbackAt,
    gradeReceiptDigest:g.gradeReceiptDigest,finalDigest:g.finalDigest};
  if(!old||dt(x.readbackAt)<dt(old.readbackAt)||dt(x.readbackAt)===dt(old.readbackAt)&&binding(x)<binding(old))pairs.set(k,row);
  else bump("repeat_exact_threshold");
 }
 const output=[...pairs.values()];
 // The writer accepts only this module's validated, immutable pair set;
 // arbitrary direct score rows remain available solely to pure local math tests.
 if(rows.every(x=>admittedObservations.has(x))&&grades.every(x=>admittedGrades.has(x))){for(const x of output)Object.freeze(x);Object.freeze(output);admittedPairSets.add(output);}
 return {pairs:output,rejected};
}
const mix=(x,w)=>({higher:(1-w)*x.mass.higher+w*(1-x.mass.tie)*x.pHigher,
 lower:(1-w)*x.mass.lower+w*(1-x.mass.tie)*(1-x.pHigher),tie:x.mass.tie});
const loss=(x,w)=>{const p=mix(x,w);return {brier:masses.reduce((s,k)=>s+(p[k]-Number(x.outcome===k))**2,0),
 logLoss:-Math.log(Math.max(1e-12,p[x.outcome]))};};
const stats=xs=>{const decisions=xs.filter(x=>x.outcome!=="tie");return {rows:xs.length,decisions:decisions.length,push:xs.length-decisions.length,
 distinctGames:new Set(decisions.map(event)).size,slates:new Set(decisions.map(x=>day(dt(x.startAt)))).size};};
const adequate=s=>s.decisions>=300&&s.distinctGames>=30&&s.slates>=10;
function mean(xs,w){let brier=0,logLoss=0;for(const x of xs){const l=loss(x,w);brier+=l.brier;logLoss+=l.logLoss;}return {brier:brier/xs.length,logLoss:logLoss/xs.length};}
function gameCI(xs,w){
 const m=new Map();for(const x of xs){const a=m.get(event(x))??[];a.push(loss(x,w).brier-loss(x,0).brier);m.set(event(x),a);}
 const games=[...m.values()].map(a=>a.reduce((s,v)=>s+v,0)/a.length);let rng=20261221;
 const r=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng/4294967296;},boot=[];
 for(let i=0;i<1000;i++){let s=0;for(let j=0;j<games.length;j++)s+=games[Math.floor(r()*games.length)];boot.push(s/games.length);}
 return boot.sort((a,b)=>a-b).filter((_,i)=>i===25||i===974);
}
function fit(pairs,fitAt){
 const groups=new Map();for(const x of pairs)(groups.get(group(x))??groups.set(group(x),[]).get(group(x))).push(x);
 const result=[];
 for(const [k,sourceRows] of [...groups].sort(([a],[b])=>a.localeCompare(b))){
  const xs=[...sourceRows].sort((a,b)=>dt(a.observedAt)-dt(b.observedAt)||sample(a).localeCompare(sample(b))||binding(a).localeCompare(binding(b)));
  const [scoreRevision,scoreModelRevision,platform,sport,market,tier,side]=JSON.parse(k);
  const slates=[...new Set(xs.map(x=>day(dt(x.startAt))))].sort();
  const split=slates[Math.ceil(slates.length*.65)],later=xs.filter(x=>day(dt(x.startAt))>=split);
  const cutoff=later.length?later.reduce((v,x)=>Math.min(v,dt(x.observedAt)),Infinity):NaN;
  const held=new Set(later.map(event));
  const train=xs.filter(x=>day(dt(x.startAt))<split&&!held.has(event(x))&&dt(x.gradeReadbackAt)<cutoff&&dt(x.finalReadbackAt)<cutoff);
  const training=stats(train),validation=stats(later),inputDigest=sha(key([...train,...later].map(x=>key([x.packetDigest,x.receiptDigest,x.gradeReceiptDigest,x.finalDigest,sample(x)])).sort()));
  const base={scoreRevision,scoreModelRevision,platform,sport,market,tier,side,fitAt,training,validation,researchOnly:true,approved:false,calibrated:false,
   rows:validation.decisions,distinctGames:validation.distinctGames,inputDigest,weight:0,status:"insufficient_chronological_sample"};
  if(!adequate(training)||!adequate(validation)){result.push(base);continue;}
  let w=0,best=mean(train,0);for(const v of [.05,.1,.15,.2,.25,.3,.35,.4,.45,.5,.55,.6,.65,.7,.75,.8,.85,.9,.95]){
   const m=mean(train,v);if(m.brier<best.brier-1e-12){w=v;best=m;}
  }
  const incumbent=mean(later,0),candidate=mean(later,w),ci=gameCI(later,w);
  const verified=w>0&&candidate.brier<incumbent.brier&&candidate.logLoss<incumbent.logLoss&&ci[1]<0;
  const lastFinalAt=new Date([...train,...later].reduce((v,x)=>Math.max(v,dt(x.finalAt)),-Infinity)).toISOString();
  const lastGradeReadbackAt=new Date([...train,...later].reduce((v,x)=>Math.max(v,dt(x.gradeReadbackAt)),-Infinity)).toISOString();
  result.push({...base,weight:verified?w:0,status:verified?"positive_heldout_research_fit":"no_positive_heldout_fit",inputDigest,lastFinalAt,lastGradeReadbackAt,
   trainingBrier:best.brier,heldout:{incumbent,candidate,gameClusterCI95:ci}});
 }
 return result;
}
module.exports={observations,finalRows,pair,fit,mix,KEY,verifiedPairSet:x=>admittedPairSets.has(x)};
