"use strict";
// Counts-only, cross-slot deduplicated daily performance of immutable morning paper forecasts.
// Direction is derived from the frozen probability mass (a diagnostic, not a user pick or a platform settlement).
const KIND="public_paper_grade_performance_v1";
const finite=x=>typeof x==="number"&&Number.isFinite(x);
const dedupeKey=r=>JSON.stringify([r.platform,r.sport,r.market,r.period,r.eventId,r.playerId,r.line,r.tier]);
const sideOf=(p,sides)=>{
 if(!p||!["higher","lower"].every(k=>finite(p[k])&&p[k]>=0&&p[k]<=1)||p.higher===p.lower)return null;
 const s=p.higher>p.lower?"higher":"lower";
 return Array.isArray(sides)&&sides.includes(s==="higher"?"Higher":"Lower")?s:null;
};
// Tier of the scored side: a two-sided alternate (sideTiers) pays a different tier per side, e.g. Lower on a
// Goblin line is a Demon pick. Rows without sideTiers, or without a scored side, keep the offer's tier.
const tierOf=r=>{const s=r.sideTiers?sideOf(r.probability,r.sides):null;return (s&&r.sideTiers[s==="higher"?"Higher":"Lower"])||r.tier;};
// Why a decided forecast has no scored direction. These rows are graded (their probabilities are scored); they are never voids.
function noDirectionReason(p,sides){
 if(!p||!["higher","lower"].every(k=>finite(p[k])&&p[k]>=0&&p[k]<=1))return "no_probability";
 if(p.higher===p.lower)return "tied_probability";
 if(!Array.isArray(sides)||!sides.length)return "offered_sides_unknown";
 return "preferred_side_not_offered";
}
function confidenceBin(r){
 const p=normHigher(r.probability);if(p===null)return "no_probability";
 const c=Math.max(p,1-p);
 return c<0.55?"lt_0.55":c<0.6?"0.55_0.60":c<0.7?"0.60_0.70":"ge_0.70";
}
const normHigher=p=>p&&finite(p.higher)&&finite(p.lower)&&p.higher+p.lower>0?p.higher/(p.higher+p.lower):null;
// Pacific freeze date and hour of the original frozen frame, e.g. "2026-12-06T09".
function cohortOf(asOf){
 const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}).formatToParts(new Date(asOf)).map(x=>[x.type,x.value]));
 return parts.year+"-"+parts.month+"-"+parts.day+"T"+parts.hour;
}
function emptyCell(){
 return {rows:0,correct:0,incorrect:0,push:0,void:0,pending:0,noDirection:0,noDirectionReasons:{},offeredSideWhenAvoided:{won:0,lost:0},_n:0,_brier:0,_log:0,_bBrier:0,_bLog:0,_pBrier:0,_pLog:0,_bn:0,_pl:[],
  hits:{alwaysHigher:0,alwaysLower:0,historicalFrequency:0},decidedBaseline:0};
}
const clamp=p=>Math.min(1-1e-6,Math.max(1e-6,p));
function add(cell,r){
 cell.rows++;
 const side=sideOf(r.probability,r.sides);
 const decided=r.outcome==="higher"||r.outcome==="lower";
 if(r.outcome==="tie")cell.push++;
 else if(r.outcome==="void")cell.void++;
 else if(r.outcome==="pending"||!decided)cell.pending++;
 else if(!side){cell.noDirection++;const why=noDirectionReason(r.probability,r.sides);cell.noDirectionReasons[why]=(cell.noDirectionReasons[why]??0)+1;
  // Preferred side hidden (e.g. PrizePicks goblin/demon offer only Higher): record how the only offered side resolved.
  if(why==="preferred_side_not_offered"&&Array.isArray(r.sides)&&r.sides.length===1){const off=r.sides[0]==="Higher"?"higher":"lower";if(r.outcome===off)cell.offeredSideWhenAvoided.won++;else cell.offeredSideWhenAvoided.lost++;}}
 else if(r.outcome===side)cell.correct++;
 else cell.incorrect++;
 if(decided){
  const y=r.outcome==="higher"?1:0,p=normHigher(r.probability),b=normHigher(r.baseline);
  if(p!==null)cell._pl.push({t:Date.parse(r.asOf)||0,p,y});
  if(p!==null){cell._n++;cell._brier+=(p-y)**2;cell._log+=-(y*Math.log(clamp(p))+(1-y)*Math.log(clamp(1-p)));}
  if(p!==null&&b!==null){
   cell._bn++;cell._pBrier+=(p-y)**2;cell._pLog+=-(y*Math.log(clamp(p))+(1-y)*Math.log(clamp(1-p)));cell._bBrier+=(b-y)**2;cell._bLog+=-(y*Math.log(clamp(b))+(1-y)*Math.log(clamp(1-b)));
   cell.decidedBaseline++;
   if(y===1)cell.hits.alwaysHigher++;else cell.hits.alwaysLower++;
   if(b!==0.5&&(b>0.5?1:0)===y)cell.hits.historicalFrequency++;
  }
 }
}
const SHRINK_GRID=[1,0.9,0.8,0.7,0.6,0.5,0.4,0.3,0.2,0.1,0];
const brierOf=(rows,l)=>rows.reduce((s,x)=>s+(0.5+l*(x.p-0.5)-x.y)**2,0)/rows.length;
// Post-hoc, descriptive only: fit a probability-shrinkage factor on the earlier 60% (chronological) and score it on the later 40%.
// This is not a model, is never used for ranking, and never alters a frozen prediction.
function shrinkDiagnostic(pl){
 if(pl.length<50)return null;
 const rows=[...pl].sort((a,b)=>a.t-b.t),cut=Math.floor(rows.length*0.6),fit=rows.slice(0,cut),hold=rows.slice(cut);
 let best=1,bb=Infinity;for(const l of SHRINK_GRID){const b=brierOf(fit,l);if(b<bb-1e-12){bb=b;best=l;}}
 return {kind:"post_hoc_shrinkage_chronological_holdout_v1",fitRows:fit.length,holdoutRows:hold.length,fittedShrink:best,holdoutBrierIncumbent:brierOf(hold,1),holdoutBrierShrunk:brierOf(hold,best),holdoutBrierNoSkill:brierOf(hold,0),
  holdoutImproves:brierOf(hold,best)<brierOf(hold,1),promotionEligible:false,descriptiveOnly:true};
}
function finish(c){
 const decided=c.correct+c.incorrect;
 const out={rows:c.rows,correct:c.correct,incorrect:c.incorrect,push:c.push,void:c.void,pending:c.pending,noDirection:c.noDirection,noDirectionReasons:c.noDirectionReasons,offeredSideWhenAvoided:c.offeredSideWhenAvoided,decided,
  hitRate:decided?c.correct/decided:null,
  shrinkDiagnostic:shrinkDiagnostic(c._pl),
  brier:c._n?c._brier/c._n:null,logLoss:c._n?c._log/c._n:null,probabilityRows:c._n,
  pairedBaseline:c._bn?{rows:c._bn,incumbentBrier:c._pBrier/c._bn,incumbentLogLoss:c._pLog/c._bn,historicalBrier:c._bBrier/c._bn,historicalLogLoss:c._bLog/c._bn,
   alwaysHigherHitRate:c.hits.alwaysHigher/c.decidedBaseline,alwaysLowerHitRate:c.hits.alwaysLower/c.decidedBaseline,
   historicalFrequencyHitRate:c.hits.historicalFrequency/c.decidedBaseline}:null};
 return out;
}
function summarize(grades,{generatedAt,sources=null}={}){
 const kept=new Map(),conflicts=new Set();
 let input=0;
 for(const r of grades){
  input++;
  if(!r||!r.sport||!r.platform||!r.market||typeof r.asOf!=="string")continue;
  const k=dedupeKey(r),old=kept.get(k);
  if(!old){kept.set(k,r);continue;}
  // Earliest original frame is the forecast; a later slot is only a duplicate. Resolved results must agree.
  const resolved=x=>x.outcome!=="pending";
  if(resolved(old)&&resolved(r)&&(old.outcome!==r.outcome||old.actual!==r.actual))conflicts.add(k);
  const first=Date.parse(r.asOf)<Date.parse(old.asOf)?r:old,second=first===r?old:r;
  kept.set(k,resolved(first)||!resolved(second)?first:{...first,outcome:second.outcome,actual:second.actual,officialFinalAt:second.officialFinalAt});
 }
 for(const k of conflicts)kept.delete(k);
 const dims={overall:()=>"all",overallExcludingDemons:r=>tierOf(r)==="demon"?null:"all",bySport:r=>r.sport,byPlatform:r=>r.platform,byMarket:r=>r.sport+"|"+r.market,byTier:r=>tierOf(r)??"unclassified",
  byModel:r=>r.model??"unknown",byDirection:r=>r.sport+"|"+(sideOf(r.probability,r.sides)??"none"),byMarketDirection:r=>r.sport+"|"+r.market+"|"+(sideOf(r.probability,r.sides)??"none"),byConfidence:r=>r.sport+"|"+confidenceBin(r),bySportPlatformTier:r=>[r.sport,r.platform,tierOf(r)??"unclassified"].join("|")};
 const cells={};
 for(const d of Object.keys(dims))cells[d]=new Map();
 for(const r of kept.values())for(const [d,f] of Object.entries(dims)){
  const key=f(r);if(key===null)continue;const m=cells[d],c=m.get(key)??emptyCell();add(c,r);m.set(key,c);
 }
 const result={kind:KIND,generatedAt,paidRequests:0,modelApproved:false,originalPlatformVerified:false,researchOnly:true,calibrated:false,privateRepoUsed:false,
  rows:[],deduplication:{inputRows:input,uniqueForecasts:kept.size,conflictingDuplicatesExcluded:conflicts.size,key:"platform,sport,market,period,event,player,line,tier; earliest original frame kept"},
  directionBasis:"larger frozen Higher/Lower probability when offered; derived diagnostic, not a user selection or an operator settlement",sources};
 // Exact frozen cohorts (Pacific freeze date and hour), kept apart from each other and from the cross-slot pooled view.
 // Each cohort is deduplicated only within itself, so a 09 cohort keeps its own rows even when a 06 frame matches.
 const cohortRows=new Map();
 for(const r of grades){
  if(!r||!r.sport||!r.platform||!r.market||typeof r.asOf!=="string"||!Number.isFinite(Date.parse(r.asOf)))continue;
  const c=cohortOf(r.asOf),m=cohortRows.get(c)??new Map(),k=dedupeKey(r),old=m.get(k);
  if(!old||(old.outcome==="pending"&&r.outcome!=="pending"&&Date.parse(r.asOf)===Date.parse(old.asOf))||Date.parse(r.asOf)<Date.parse(old.asOf))m.set(k,r);
  cohortRows.set(c,m);
 }
 const cohortDims={overall:()=>"all",overallExcludingDemons:r=>tierOf(r)==="demon"?null:"all",standardOnly:r=>(r.tier??"standard")==="standard"?"all":null,
  bySport:dims.bySport,byPlatform:dims.byPlatform,byTier:dims.byTier,byMarket:dims.byMarket,byDirection:dims.byDirection,byModel:dims.byModel,byConfidence:dims.byConfidence};
 result.byCohort=Object.fromEntries([...cohortRows].sort(([a],[b])=>a<b?-1:1).map(([c,m])=>{
  const out={};
  for(const [d,f] of Object.entries(cohortDims)){
   const cs=new Map();for(const r of m.values()){const key=f(r);if(key===null)continue;const x=cs.get(key)??emptyCell();add(x,r);cs.set(key,x);}
   out[d]=["overall","overallExcludingDemons","standardOnly"].includes(d)?finish(cs.get("all")??emptyCell()):Object.fromEntries([...cs].sort(([a],[b])=>a<b?-1:1).map(([k,x])=>[k,finish(x)]));
  }
  return [c,out];
 }));
 for(const [d,m] of Object.entries(cells))
  result[d]=d==="overall"||d==="overallExcludingDemons"?finish(m.get("all")??emptyCell()):Object.fromEntries([...m].sort(([a],[b])=>a<b?-1:1).map(([k,c])=>[k,finish(c)]));
 return result;
}
function validatePublic(x,at){
 const t=Date.parse(x.generatedAt);
 if(x.kind!==KIND||x.paidRequests!==0||x.modelApproved!==false||x.originalPlatformVerified!==false||x.calibrated!==false||x.privateRepoUsed!==false||
  !Number.isFinite(t)||t>at||!x.overall||!x.deduplication||/offerId|playerId|providerPlayer/.test(JSON.stringify(x)))throw Error("paper grade performance contract");
 return {t};
}
const SECONDARY_KIND="public_nba_secondary_threshold_performance_v1";
function validateSecondary(x,at){
 const t=Date.parse(x.generatedAt);
 if(x.kind!==SECONDARY_KIND||x.secondarySource!==true||x.source!=="The Odds API"||x.nativeOffersVerified!==false||x.platformSettlementVerified!==false||
  x.paidRequests!==0||x.modelApproved!==false||x.originalPlatformVerified!==false||x.calibrated!==false||x.privateRepoUsed!==false||
  !Number.isFinite(t)||t>at||!x.overall||!x.deduplication||/offerId|playerId|providerPlayer|nativePlayer/.test(JSON.stringify(x)))throw Error("secondary threshold performance contract");
 return {t};
}
module.exports={cohortOf,SECONDARY_KIND,validateSecondary,KIND,summarize,validatePublic,dedupeKey,sideOf,tierOf};
