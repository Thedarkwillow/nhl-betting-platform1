"use strict";
// Goblin, Demon and Underdog alternate-line research (owner priority Dec 9 23:39 PT): frozen V1-V4 (and V5, which
// equals V4 until a layer earns weight) scored on IDENTICAL graded alternate-tier offers. Frozen modules are only
// called. Estimated hit probability (the model's P(Higher)) is kept separate from statistical confidence (Wilson
// intervals on observed hit rates, slate count, sample size). No payout or EV ranking here; payouts stay collected.
// Each model's prospective split uses only slates on or after that model's own reserve opening date.
const frozen=require("./model-challenger-evaluation.cjs");
const v1=require("./full-context-distribution.cjs"),v2=require("./full-context-v2.cjs");
const v3eval=require("./challenger-v3-evaluation.cjs"),v4eval=require("./challenger-v4-evaluation.cjs");
const KIND="public_tier_challenger_research_v1",dt=Date.parse,finite=Number.isFinite;
const M=v4eval.MODELS,KEYS={v1:M.frozen,v2:M.v2,v3:M.v3frozen,v4:M.v3};
const RESERVES={v1:"2026-12-08",v2:"2026-12-09",v3:"2026-12-10",v4:"2026-12-10"};
const TIERS={goblin:r=>r.platform==="PrizePicks"&&r.tier==="goblin",demon:r=>r.platform==="PrizePicks"&&r.tier==="demon",underdogAlternate:r=>r.platform==="Underdog"&&r.tier==="native_variant"};
function wilson(k,n){if(!n)return null;const z=1.96,p=k/n,d=1+z*z/n,c=(p+z*z/(2*n))/d,h=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;return [Math.round((c-h)*1e4)/1e4,Math.round((c+h)*1e4)/1e4];}
const key=r=>JSON.stringify([r.platform,r.sport,r.market,r.period,r.eventId,r.playerId,r.line,r.tier]);
function buildTierRows(grades,finals,tier){
 const kept=new Map();
 for(const r of grades){if(!r||!TIERS[tier](r)||!["higher","lower"].includes(r.outcome)||!(dt(r.asOf)<dt(r.startAt))||!finite(r.line))continue;
  const k=key(r),o=kept.get(k);if(!o||dt(r.asOf)<dt(o.asOf))kept.set(k,r);}
 const idx=frozen.indexHistory(finals);
 // Coverage funnel per sport|market: unique decided pregame offers -> with prior player history -> with incumbent
 // probability. Names why rows are not scorable (feature recovery targets), counts only.
 const funnel={},hasHist=new Set(finals.map(v=>v.sport+"|"+v.market+"|"+v.playerId));
 const all=[...kept.values()].map(r=>{const f=funnel[r.sport+"|"+r.market]??={unique:0,playerHistory:0,incumbent:0};f.unique++;
  if(hasHist.has(r.sport+"|"+r.market+"|"+r.playerId))f.playerHistory++;
  const x={sport:r.sport,market:r.market,platform:r.platform,tier:r.tier,slate:frozen.slateOf(r.asOf),t:dt(r.asOf),y:r.outcome==="higher"?1:0,g:r,c:{...frozen.challengers(r,idx)}};
  if(finite(x.c.champion))f.incumbent++;return x;});
 const rows=all.filter(r=>finite(r.c.champion)).sort((a,b)=>a.t-b.t);
 return {rows,idx,funnel};
}
const {GROUP_LISTS,withoutAblation}=require("./ablation-skip.cjs");
// Standard graded rows used only for calibration. The models read each row's grade, slate, time and outcome, never the
// extra comparison forecasts buildRows also computes from history (about 80 ms a row). With no history those are left
// out; which rows are kept, and their order, depend only on the grade, so the rows are otherwise the same.
const stdTrainingRows=grades=>require("./challenger-v2-evaluation.cjs").buildRows(grades,[]).rows;
// The opponent factor depends only on the history index and these four fields, and every offer on a board shares its
// freeze clock, so each distinct value is computed once.
const factors=new WeakMap();
function opponentFactor(idx,r){
 const memo=factors.get(idx)??factors.set(idx,new Map()).get(idx),k=JSON.stringify([r.sport,r.market,r.asOf,r.opponent]);
 if(!memo.has(k))memo.set(k,frozen.opponentFactor(idx,r));
 return memo.get(k);
}
// Score one model on rows at/after `cut`, trained on graded STANDARD rows before the cut (calibration rows), as in
// that model's own evaluation. Each model call is the frozen function.
function scoreModel(name,rows,stdTrain,finals,idx,cut,{nba,nhl,nfl,skipAblation=false}){
 if(skipAblation)return withoutAblation(name,()=>scoreModel(name,rows,stdTrain,finals,idx,cut,{nba,nhl,nfl}));
 const holdout=rows.filter(r=>r.slate>=cut);if(!holdout.length)return holdout;
 const slates=[...new Set(stdTrain.map(r=>r.slate))].sort();
 const opts={cutMs:dt(cut+"T08:00:00Z"),sides:frozen.sides,opponentFactor,calibrationRows:stdTrain.filter(r=>r.slate<cut),calibrationCutMs:slates.length?dt(slates[0]+"T08:00:00Z"):NaN};
 if(name==="v1")v1.applyDistribution(rows,holdout,finals,idx,opts);
 else if(name==="v2")v2.applyDistribution(rows,holdout,finals,idx,opts);
 else if(name==="v3")v3eval.applyV3(holdout,finals,idx,opts);
 else v4eval.applyV4(holdout,finals,idx,{...opts,nba,nhl,nfl});
 return holdout;
}
function summary(rows,k){const xs=rows.filter(r=>finite(r.c[k]));if(!xs.length)return null;const m=frozen.metrics(xs.map(r=>({p:r.c[k],y:r.y})));
 const hits=xs.filter(r=>r.y===1).length;return {...m,higherHits:hits,higherRate:Math.round(hits/xs.length*1e4)/1e4,higherCi95:wilson(hits,xs.length),slates:new Set(xs.map(r=>r.slate)).size};}
// Estimated probability vs observed rate: deciles of the model's P(Higher) with Wilson intervals (confidence).
function bins(rows,k){const xs=rows.filter(r=>finite(r.c[k]));const out=[];
 for(let b=0;b<10;b++){const s=xs.filter(r=>Math.min(9,Math.floor(r.c[k]*10))===b);if(!s.length)continue;const h=s.filter(r=>r.y===1).length;
  out.push({estimated:[b/10,(b+1)/10],n:s.length,meanEstimated:Math.round(s.reduce((a,r)=>a+r.c[k],0)/s.length*1e4)/1e4,observedHigher:Math.round(h/s.length*1e4)/1e4,ci95:wilson(h,s.length)});}
 return out;}
// Report metadata shared by the serial run and every parallel part (everything except the per-tier results).
function reportMeta(generatedAt){
 return {kind:KIND,generatedAt,researchOnly:true,modelApproved:false,promotionEligible:false,paidRequests:0,
  frozenRevisions:{v1:"bfc753a139e7ba6e",v2:"137b7706d58d6b6d",v3:"15388355475c7ef7",v4:"62d35e5e7dc4b7cc"},v5:"development V5 = V4 blended by published V5 layer weights (0 until validated on earlier slates); separate alternate-tier V5 context development weights are fitted and tested chronologically, never shared with Standard",
  rule:"Hit-probability research on identical alternate-tier offers. 'estimated' is a model's P(Higher); confidence is the Wilson interval, rows and slates behind an observed rate. Prospective = slates on or after each model's own reserve date. No payout optimisation; no recommendation.",tiers:{}};
}
const PHASES=["development","prospective"];
// One tier. phases selects the development block, the prospective block or both (serial order). The frozen apply
// functions write only their own r.c keys for the rows they score, and the prospective block deletes every model key
// before each model, so the prospective block on fresh rows equals the prospective block after development (checked
// by test/tier-challenger-parts.test.cjs and the workflow's parity job). onStage receives counts-only timings.
function evaluateTier(tier,grades,finals,{nba=null,nhl,nfl=null,nflPbp=null,nbaTracking=null,std,v5Weights={}},{phases=PHASES,onStage=null,skipAblation=false}={}){
 const t0=Date.now(),stage=(phase,model,rows,s)=>{if(onStage)onStage({tier,phase,model,rows,seconds:Math.round((Date.now()-s)/1000)});};
 const {rows,idx,funnel}=buildTierRows(grades,finals,tier);stage("build",null,rows.length,t0);if(!rows.length)return {rows:0,funnel};
 const slates=[...new Set(rows.map(r=>r.slate))].sort(),devCut=slates[Math.max(0,Math.floor(slates.length*0.6))]??slates[0];
 const t={funnel,rows:rows.length,slates:slates.length,alwaysHigher:{hits:rows.filter(r=>r.y===1).length,rate:Math.round(rows.filter(r=>r.y===1).length/rows.length*1e4)/1e4,ci95:wilson(rows.filter(r=>r.y===1).length,rows.length)},
  development:{label:"development evidence (retrospective; not a test)",cut:devCut,models:{},bySport:{},byMarket:{},probabilityBins:{}},prospective:{}};
 if(phases.includes("development")){
  // Development: one common cut, every model, identical rows.
  for(const name of ["v1","v2","v3","v4"]){const s=Date.now();const h=scoreModel(name,rows,std,finals,idx,devCut,{nba,nhl,nfl,skipAblation});stage("development",name,h.length,s);}
  // V5 on the same rows: V4 blended by published V5 weights (0 until validated) -> equals V4 while unweighted.
  for(const r of rows)if(finite(r.c[KEYS.v4]))r.c.fullContextV5=require("./challenger-v5-evaluation.cjs").combineV5(r.c[KEYS.v4],{},v5Weights,false);
  const dev=rows.filter(r=>r.slate>=devCut&&Object.values(KEYS).every(k=>finite(r.c[k])));
  // Separate test of V5 contextual layers. Do not rewrite earlier V1-V4
  // metrics or count a retrospective fit as a genuine prospective forecast.
  const A=require("./v5-multisport-context.cjs"),aix=A.historyIndex(finals);
  for(const r of dev){r.advanced=A.inputs(r.g,r.c,aix,{nba,nhl,nflPbp,nbaTracking});r.researchProfile=A.profile(r.g,aix);}
  const ds=[...new Set(dev.map(r=>r.slate))].sort(),next=ds[Math.floor(ds.length/2)],fit=dev.filter(r=>r.slate<next),test=dev.filter(r=>r.slate>=next);
  const cut=test.reduce((n,r)=>Math.min(n,r.t),Infinity),aw=A.fit(fit,KEYS.v4,cut);
  const paired=test.filter(r=>finite(r.c[KEYS.v4]));
  for(const r of paired)r.c.v5Advanced=A.apply(r.c[KEYS.v4],r.g,r.advanced,aw);
  t.development.advancedWeights=aw;
  t.development.advancedContext={testCut:next,rows:paired.length,v4:summary(paired,KEYS.v4),v5:summary(paired,"v5Advanced"),coverage:A.report(paired,KEYS.v4,aw),correlationResearch:A.correlationReport(paired,aix),researchOnly:true};

  for(const [name,k] of Object.entries(KEYS))t.development.models[name]=summary(dev,k);
  t.development.models.historicalFrequency=summary(dev,"historicalFrequency");t.development.models.v5=summary(dev,"fullContextV5");t.development.identicalRows=dev.length;
  for(const s of [...new Set(dev.map(r=>r.sport))].sort()){const x=dev.filter(r=>r.sport===s);t.development.bySport[s]={rows:x.length,alwaysHigherRate:Math.round(x.filter(r=>r.y===1).length/x.length*1e4)/1e4,ci95:wilson(x.filter(r=>r.y===1).length,x.length),models:Object.fromEntries(Object.entries(KEYS).map(([n,k])=>[n,summary(x,k)]))};}
  for(const m of [...new Set(dev.map(r=>r.sport+"|"+r.market))].sort()){const x=dev.filter(r=>r.sport+"|"+r.market===m);if(x.length<10)continue;t.development.byMarket[m]={rows:x.length,alwaysHigherRate:Math.round(x.filter(r=>r.y===1).length/x.length*1e4)/1e4,ci95:wilson(x.filter(r=>r.y===1).length,x.length),v4:summary(x,KEYS.v4)};}
  for(const [name,k] of Object.entries(KEYS))t.development.probabilityBins[name]=bins(dev,k);
 }
 if(phases.includes("prospective")){
  // Prospective: each model on its own reserve slates only.
  for(const [name,open] of Object.entries(RESERVES)){for(const r of rows)for(const k of Object.values(KEYS))delete r.c[k];
   const s=Date.now();const h=scoreModel(name,rows,std,finals,idx,open,{nba,nhl,nfl,skipAblation});stage("prospective",name,h.length,s);const m=summary(h,KEYS[name]);
   t.prospective[name]={opensFrom:open,rows:h.length,slates:new Set(h.map(r=>r.slate)).size,gate:{slates:10,rows:300},metrics:m,probabilityBins:bins(h,KEYS[name])};}
 }
 return t;
}
function tierInputs(grades,finals,{nba=null,nfl=null,nflPbp=null,nbaTracking=null,stdRows=null,v5Weights={}}){
 const nhl=require("./nhl-context-v4.cjs").buildNhlContext(finals);
 const std=stdRows??stdTrainingRows(grades);
 return {nba,nhl,nfl,nflPbp,nbaTracking,std,v5Weights};
}
function evaluateTiers(grades,finals,{generatedAt,nba=null,nfl=null,nflPbp=null,nbaTracking=null,stdRows=null,v5Weights={},onStage=null}){
 const ctx=tierInputs(grades,finals,{nba,nfl,nflPbp,nbaTracking,stdRows,v5Weights});
 const out=reportMeta(generatedAt);
 for(const tier of Object.keys(TIERS))out.tiers[tier]=evaluateTier(tier,grades,finals,ctx,{onStage});
 return out;
}
function validatePublic(x){if(x?.kind!==KIND||x.modelApproved!==false||x.promotionEligible!==false||/"(playerId|eventId|offerId|player)"/.test(JSON.stringify(x)))throw Error("tier_research_contract");return true;}
module.exports={KIND,PHASES,reportMeta,tierInputs,evaluateTier,evaluateTiers,buildTierRows,bins,summary,validatePublic,TIERS,RESERVES,scoreModel,stdTrainingRows,opponentFactor,withoutAblation,GROUP_LISTS,KEYS};

