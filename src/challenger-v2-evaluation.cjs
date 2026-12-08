"use strict";
// Evaluation of full-context CHALLENGER v2 against the frozen revision, on identical forecast rows.
// The frozen revision (bfc753a139e7ba6e) is only called, never modified. Two splits are reported:
//  - development: the rolling cut already inspected during development (evidence for building v2, not a test);
//  - prospective reserve: slates on or after v2's own opening date, scored only by the v2 source frozen when it opened.
// Gates are unchanged: 10 untouched slates and 300 rows before any qualification claim; calibration 300 rows over 3 days.
const frozen=require("./model-challenger-evaluation.cjs");
const v1=require("./full-context-distribution.cjs");
const v2=require("./full-context-v2.cjs");
const KIND="full_context_challenger_v2_evaluation_v1";
const dt=Date.parse,finite=Number.isFinite;
const clamp=p=>Math.min(1-1e-4,Math.max(1e-4,p));
const dedupeKey=r=>JSON.stringify([r.platform,r.sport,r.market,r.period,r.eventId,r.playerId,r.line,r.tier]);
const MODELS={frozen:"fullContextDistribution",frozenRaw:"fullContextDistributionRaw",frozenAnchored:"fullContextAnchored",v2:"fullContextV2",v2Raw:"fullContextV2Raw",v2Anchored:"fullContextV2Anchored"};

function buildRows(grades,finals){
 const kept=new Map();
 for(const r of grades){
  if(!r||!["higher","lower"].includes(r.outcome)||typeof r.asOf!=="string"||!(dt(r.asOf)<dt(r.startAt))||!finite(r.line)||r.tier!=="standard")continue;
  const k=dedupeKey(r),old=kept.get(k);if(!old||dt(r.asOf)<dt(old.asOf))kept.set(k,r);
 }
 const idx=frozen.indexHistory(finals);
 const rows=[...kept.values()].map(r=>({sport:r.sport,market:r.market,platform:r.platform,slate:frozen.slateOf(r.asOf),t:dt(r.asOf),y:r.outcome==="higher"?1:0,g:r,
  c:{...frozen.challengers(r,idx)}})).filter(r=>finite(r.c.champion)).sort((a,b)=>a.t-b.t);
 return {rows,idx};
}
// Paired slate-clustered bootstrap of the Brier difference (v2 minus frozen; negative favours v2), on rows both scored.
function pairedDiff(rows,a,b,{seed=20261208,reps=1000}={}){
 const by=new Map();
 for(const r of rows){if(!finite(r.c[a])||!finite(r.c[b]))continue;(by.get(r.slate)??by.set(r.slate,[]).get(r.slate)).push((clamp(r.c[b])-r.y)**2-(clamp(r.c[a])-r.y)**2);}
 const cl=[...by.values()],all=cl.flat();if(!all.length)return {n:0};
 const meanAll=all.reduce((s,x)=>s+x,0)/all.length;
 if(cl.length<2)return {n:all.length,slates:cl.length,brierDiff:Math.round(meanAll*1e5)/1e5,ci95:null,note:"fewer than 2 slates: no interval"};
 let st=seed>>>0;const rnd=()=>{st=(st*1664525+1013904223)>>>0;return st/4294967296;};
 const d=[];for(let i=0;i<reps;i++){let s=0,n=0;for(let j=0;j<cl.length;j++){const c=cl[Math.floor(rnd()*cl.length)];for(const x of c){s+=x;n++;}}d.push(s/n);}
 d.sort((x,y)=>x-y);
 return {n:all.length,slates:cl.length,brierDiff:Math.round(meanAll*1e5)/1e5,ci95:[Math.round(d[Math.floor(reps*0.025)]*1e5)/1e5,Math.round(d[Math.floor(reps*0.975)-1]*1e5)/1e5]};
}
function split(rows,idx,finals,cut){
 const slates=[...new Set(rows.map(r=>r.slate))].sort();
 const train=rows.filter(r=>r.slate<cut),holdout=rows.filter(r=>r.slate>=cut);
 for(const r of rows)for(const k of Object.values(MODELS))delete r.c[k];
 const opts={cutMs:dt(cut+"T08:00:00Z"),sides:frozen.sides,opponentFactor:frozen.opponentFactor,calibrationRows:train,calibrationCutMs:slates.length?dt(slates[0]+"T08:00:00Z"):NaN};
 const a=v1.applyDistribution(rows,holdout,finals,idx,opts);
 const b=v2.applyDistribution(rows,holdout,finals,idx,opts);
 const both=holdout.filter(r=>finite(r.c[MODELS.frozen])&&finite(r.c[MODELS.v2]));
 const report=set=>Object.fromEntries(Object.entries(MODELS).map(([name,k])=>[name,frozen.metrics(set.filter(r=>finite(r.c[k])).map(r=>({p:r.c[k],y:r.y})))]));
 const bySport={};for(const s of [...new Set(both.map(r=>r.sport))].sort())bySport[s]={rows:both.filter(r=>r.sport===s).length,models:report(both.filter(r=>r.sport===s)),
  v2VsFrozen:pairedDiff(both.filter(r=>r.sport===s),MODELS.frozen,MODELS.v2)};
 return {cut,rows:{train:train.length,holdout:holdout.length,pairedScored:both.length},holdoutSlates:new Set(holdout.map(r=>r.slate)).size,
  paired:report(both),v2VsFrozen:pairedDiff(both,MODELS.frozen,MODELS.v2),v2AnchoredVsFrozenAnchored:pairedDiff(holdout,MODELS.frozenAnchored,MODELS.v2Anchored),bySport,
  frozen:{featureCoverage:a.featureCoverage,neutralized:a.neutralizedForCoverageMismatch,calibration:a.calibration,anchoring:a.anchoring},
  v2:{featureCoverage:b.featureCoverage,neutralized:b.neutralizedForCoverageMismatch,calibration:b.calibration,anchoring:b.anchoring,ablation:b.ablation,diagnostics:b.diagnostics}};
}
function evaluateV2(grades,finals,{generatedAt,reserve,holdoutShare=0.4}){
 const {rows,idx}=buildRows(grades,finals);
 const slates=[...new Set(rows.map(r=>r.slate))].sort();
 const devCut=slates[Math.max(1,Math.floor(slates.length*(1-holdoutShare)))]??null;
 const out={kind:KIND,generatedAt,researchOnly:true,modelApproved:false,promotionEligible:false,paidRequests:0,
  frozenRevision:"bfc753a139e7ba6e",challenger:{label:"full-context-v2",revision:reserve?.currentRevision??null,changes:["NBA and NHL home/away (venueV2 schedule fact) in training and forecasts","NHL defense versus position (explicit groups)"],removedAfterDevelopment:[{feature:"head-to-head",reason:"development ablation helpsBy -0.00033 (run 48137027961)",at:"2026-12-08"}]},
  rule:"Development results come from slates already inspected and are not a test. Only the prospective reserve, scored by the v2 source frozen when it opened, can support a claim, after 10 slates and 300 rows.",
  development:devCut?{...split(rows,idx,finals,devCut),label:"development evidence (rolling cut already inspected)"}:null,reserve:null};
 if(reserve&&/^\d{4}-\d{2}-\d{2}$/.test(reserve.opensFrom??"")){
  const intact=!!reserve.frozenRevision&&reserve.frozenRevision===reserve.currentRevision;
  const r=split(rows,idx,finals,reserve.opensFrom);
  out.reserve={opensFrom:reserve.opensFrom,frozenRevision:reserve.frozenRevision,currentRevision:reserve.currentRevision??null,untouched:intact,
   status:!intact?"challenger_changed_after_reserve_opened_development_evidence_only":r.rows.holdout?"collecting_untouched_slates":"awaiting_first_graded_reserve_slate",
   gateSampleSufficient:r.holdoutSlates>=10&&r.rows.pairedScored>=300,...r};
 }
 return out;
}
function validatePublic(x){
 if(x?.kind!==KIND||x.modelApproved!==false||x.promotionEligible!==false||x.paidRequests!==0||x.frozenRevision!=="bfc753a139e7ba6e"||
  /"(playerId|eventId|offerId|player)"/.test(JSON.stringify(x)))throw Error("challenger_v2_contract");
 return true;
}
const V2_FILES=["src/full-context-v2.cjs","src/challenger-v2-evaluation.cjs"];
module.exports={KIND,MODELS,V2_FILES,buildRows,pairedDiff,evaluateV2,validatePublic};
