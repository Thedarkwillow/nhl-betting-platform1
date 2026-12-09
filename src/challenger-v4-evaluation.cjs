"use strict";
// Evaluation of full-context CHALLENGER v4 against the frozen v1 (bfc753a139e7ba6e), v2 (137b7706d58d6b6d) and v3
// (15388355475c7ef7) revisions on identical graded forecast rows. Frozen modules are only called. Splits:
//  - development: rolling cut over slates already inspected (evidence for building v4, not a test);
//  - prospective reserve: slates on or after v4's own opening date, scored only by the v4 source frozen when it opened.
// Gates unchanged: 10 untouched slates and 300 paired rows; calibration needs 300 rows over 3 days.
const frozen=require("./model-challenger-evaluation.cjs");
const v1=require("./full-context-distribution.cjs");
const v2=require("./full-context-v2.cjs");
const v2eval=require("./challenger-v2-evaluation.cjs");
const v3=require("./full-context-v4.cjs");
const v3eval=require("./challenger-v3-evaluation.cjs");
const KIND="full_context_challenger_v4_evaluation_v1";
const dt=Date.parse,finite=Number.isFinite,r5=x=>finite(x)?Math.round(x*1e5)/1e5:null;
const MODELS={frozen:"fullContextDistribution",v2:"fullContextV2",v3frozen:"fullContextV3",v3:"fullContextV4",v3Raw:"fullContextV4Raw",v3Anchored:"fullContextV4Anchored"};
const V4_FILES=["src/full-context-v4.cjs","src/nba-context-v4.cjs","src/nhl-context-v4.cjs","src/nfl-context-v4.cjs","src/challenger-v4-evaluation.cjs","src/full-context-v2.cjs"];
// Fit v3 market models on history before cutMs and return threshold probabilities for target rows.
function scoreV3(targets,finals,idx,{cutMs,opponentFactor,names=v3.MODEL_NAMES,models=null,force={},training=null,coverage=null,nba=null,nhl=null,nfl=null}){
 const markets=[...new Set(targets.map(r=>r.sport+"|"+r.market))];
 const tr=training??v3.trainingRows(finals,{cutMs,markets,nba,nhl,nfl}),fitted=models??new Map();
 if(!models)for(const mk of markets){const rows=tr.rowsFor(mk).filter(x=>x.t<cutMs);if(coverage)coverage(rows);const M=v3.fitMarket3(rows,names,force[mk]??{});if(M)fitted.set(mk,M);}
 const out=[];
 for(const r of targets){const M=fitted.get(r.sport+"|"+r.market);if(!M)continue;
  const x=v3.forecastFeatures3(r.g,idx,{opponentFactor:opponentFactor(idx,r.g).factor,teamSeries:tr.teamSeries,tKey:tr.tKey,tix:tr.tix,nba,nhl,nfl,startOf:tr.startOf});if(!x)continue;
  const p=v3.predict(M,x,r.g.line);if(finite(p.pHigher))out.push({r,x,M,p});}
 return {out,models:fitted,training:tr};
}
const anchoredP=(s,k)=>{const L=s.r.g.line,c=s.p.comps.map(({m,w})=>({m:Math.max(0.05,L+k*(m-L)),w}));return v3.thresholds(s.M.family,c,s.M.params,L).pHigher;};
function applyV3(holdout,finals,idx,{cutMs,opponentFactor,calibrationRows=[],calibrationCutMs=NaN,nba=null,nhl=null,nfl=null}){
 const res={markets:{},calibration:{status:"not_fitted"},anchoring:{status:"not_fitted"},ablation:{},featureCoverage:{}};
 if(!finite(cutMs)||!holdout.length)return res;
 // Training coverage accumulated market by market (rows are not kept).
 const cov={n:0,counts:{}},bump=(k,ok)=>{if(ok)cov.counts[k]=(cov.counts[k]??0)+1;};
 const coverage=rows=>{for(const x of rows){cov.n++;for(const k of v3.DIRECT)bump(k,x.f[k]!==0&&finite(x.f[k]));for(const k of [...v3.WORK,...v3.RATE]){const part=k[0]==="w"?"w":"r";bump(k,x[part]&&x[part][k]!==0&&finite(x[part][k]));}}};
 const {out,models,training}=scoreV3(holdout,finals,idx,{cutMs,opponentFactor,coverage,nba,nhl,nfl});
 for(const [mk,M] of models)res.markets[mk]={trainRows:M.trainRows,structure:M.structure,family:M.family,validation:M.validationLogScore,workloadRelSd:M.P.two?r5(M.P.two.relSd):null};
 // Training versus live-inference coverage of each feature (share of rows with a non-zero, finite value).
 const nz=(arr,get)=>arr.length?arr.filter(get).length/arr.length:0;
 for(const k of v3.DIRECT)res.featureCoverage[k]={training:r5(cov.n?(cov.counts[k]??0)/cov.n:0),live:r5(nz(out,s=>s.x.f[k]!==0&&finite(s.x.f[k])))};
 for(const k of [...v3.WORK,...v3.RATE]){const part=k[0]==="w"?"w":"r";res.featureCoverage[k]={training:r5(cov.n?(cov.counts[k]??0)/cov.n:0),live:r5(nz(out,s=>s.x[part]&&s.x[part][k]!==0&&finite(s.x[part][k])))};}
 const mismatch=Object.entries(res.featureCoverage).filter(([,c])=>c.training>=0.5&&c.live<=0.1).map(([k])=>k);
 res.trainingLiveMismatch=mismatch;
 for(const s of out){s.r.c[MODELS.v3Raw]=s.p.pHigher;s.r.c[MODELS.v3]=s.p.pHigher;}
 // Calibration and line anchoring (sportsbook-line consensus) fitted only on calibration rows scored by a model
 // trained before the first calibration slate; applied to holdout probabilities.
 const calSlates=new Set(calibrationRows.map(r=>r.slate)).size;
 if(finite(calibrationCutMs)&&calibrationRows.length){
  const cal=scoreV3(calibrationRows,finals,idx,{cutMs:calibrationCutMs,opponentFactor,nba,nhl,nfl}).out;
  // Headline v3 = the distribution re-centred toward the offered line (sportsbook consensus): mean' = line + k (mean -
  // line), k fitted on calibration rows; then probability calibration when 300 rows over 3 days exist.
  let k=null;
  if(cal.length>=100){let best={k:1,b:Infinity};for(let q=0;q<=1.0001;q+=0.1){let e=0;for(const s of cal)e+=(anchoredP(s,q)-s.r.y)**2;e/=cal.length;if(e<best.b-1e-9)best={k:Math.round(q*10)/10,b:e};}
   k=best.k;res.anchoring={status:"fitted",rows:cal.length,k,calibrationBrier:r5(best.b)};for(const s of out){const q=anchoredP(s,k);if(finite(q)){s.r.c[MODELS.v3Anchored]=q;s.r.c[MODELS.v3]=q;}}}
  else res.anchoring={status:"insufficient_rows",rows:cal.length,needs:100};
  const base=s=>k===null?s.p.pHigher:anchoredP(s,k);
  if(cal.length>=300&&calSlates>=3){const c=v2.fitCalibration(cal.map(s=>({p:base(s),y:s.r.y})).filter(x=>finite(x.p)));
   if(c.b<0.2)res.calibration={status:"no_signal_in_calibration_sample",rows:c.rows,a:c.a,b:c.b};
   else{res.calibration={status:"fitted",rows:c.rows,slates:calSlates,a:c.a,b:c.b,appliedTo:k===null?"raw":"line-anchored"};for(const s of out){const q=s.r.c[MODELS.v3];if(finite(q))s.r.c[MODELS.v3]=c.apply(q);}res.apply=c.apply;}}
  else res.calibration={status:"insufficient_calibration_rows",rows:cal.length,slates:calSlates,needs:"300 rows over 3 days"};
 }
 // Ablation on holdout: refit without each group (same structure and family); positive helpsBy = the group helped.
 const force=Object.fromEntries([...models].map(([mk,M])=>[mk,{forceStructure:M.structure,forceFamily:M.family}]));
 for(const [g,drop] of Object.entries(v3.GROUPS)){
  const names=v3.MODEL_NAMES.filter(k=>!drop.includes(k));if(names.length===v3.MODEL_NAMES.length){res.ablation[g]={status:"excluded_after_development"};continue;}
  const {out:o}=scoreV3(holdout,finals,idx,{cutMs,opponentFactor,names,force,training,nba,nhl,nfl});
  const kk=res.anchoring.status==="fitted"?res.anchoring.k:null,by=new Map(o.map(s=>[s.r,kk===null?s.p.pHigher:anchoredP(s,kk)]));let e=0,n=0;
  for(const s of out){const q=by.get(s.r);if(!finite(q))continue;const qa=res.apply?res.apply(q):q;e+=(qa-s.r.y)**2-(s.r.c[MODELS.v3]-s.r.y)**2;n++;}
  res.ablation[g]=n?{rows:n,helpsBy:r5(e/n)}:null;}
 res.excludedAfterDevelopment=v3.EXCLUDED;res.scored=out.length;delete res.apply;return res;
}
function split(rows,idx,finals,cut,nba=null,nfl=null){
 const nhl=require("./nhl-context-v4.cjs").buildNhlContext(finals);
 const slates=[...new Set(rows.map(r=>r.slate))].sort(),train=rows.filter(r=>r.slate<cut),holdout=rows.filter(r=>r.slate>=cut);
 for(const r of rows)for(const k of [...Object.values(MODELS),...Object.values(v2eval.MODELS),...Object.values(v3eval.MODELS)])delete r.c[k];
 const opts={cutMs:dt(cut+"T08:00:00Z"),sides:frozen.sides,opponentFactor:frozen.opponentFactor,calibrationRows:train,calibrationCutMs:slates.length?dt(slates[0]+"T08:00:00Z"):NaN};
 v1.applyDistribution(rows,holdout,finals,idx,opts);v2.applyDistribution(rows,holdout,finals,idx,opts);v3eval.applyV3(holdout,finals,idx,opts);
 const d3=applyV3(holdout,finals,idx,{...opts,nba,nhl,nfl});d3.nhlContext={games:nhl.games,gamesWithSpecialTeams:nhl.gamesWithSplits};
 const all=holdout.filter(r=>finite(r.c[MODELS.frozen])&&finite(r.c[MODELS.v2])&&finite(r.c[MODELS.v3frozen])&&finite(r.c[MODELS.v3]));
 const report=set=>Object.fromEntries(Object.entries({...MODELS,champion:"champion",historicalFrequency:"historicalFrequency"}).map(([n,k])=>[n,frozen.metrics(set.filter(r=>finite(r.c[k])).map(r=>({p:r.c[k],y:r.y})))]));
 const bySport={};for(const s of [...new Set(all.map(r=>r.sport))].sort()){const x=all.filter(r=>r.sport===s);bySport[s]={rows:x.length,models:report(x),
  v4VsFrozen:v2eval.pairedDiff(x,MODELS.frozen,MODELS.v3),v4VsV3:v2eval.pairedDiff(x,MODELS.v3frozen,MODELS.v3)};}
 return {cut,rows:{train:train.length,holdout:holdout.length,tripleScored:all.length},holdoutSlates:new Set(holdout.map(r=>r.slate)).size,
  models:report(all),v4VsFrozen:v2eval.pairedDiff(all,MODELS.frozen,MODELS.v3),v4VsV2:v2eval.pairedDiff(all,MODELS.v2,MODELS.v3),v4VsV3:v2eval.pairedDiff(all,MODELS.v3frozen,MODELS.v3),
  bySport,v4:d3};
}
function evaluateV4(grades,finals,{generatedAt,reserve,holdoutShare=0.4,nba=null,nbaCoverage=null,nfl=null}){
 const {rows,idx}=v2eval.buildRows(grades,finals),slates=[...new Set(rows.map(r=>r.slate))].sort();
 const devCut=slates[Math.max(1,Math.floor(slates.length*(1-holdoutShare)))]??null;
 const out={kind:KIND,generatedAt,researchOnly:true,modelApproved:false,promotionEligible:false,paidRequests:0,
  frozenRevisions:{v1:"bfc753a139e7ba6e",v2:"137b7706d58d6b6d",v3:"15388355475c7ef7"},nbaContext:nbaCoverage,challenger:{label:v3.REVISION_LABEL,revision:reserve?.currentRevision??null,
   architecture:["participation context (team last-10 share; voids settled separately)","workload model (minutes, ice minutes, attempts, carries, targets) with empirical workload uncertainty",
    "conversion per unit of workload with opponent, position, head-to-head and venue","per-market family and structure chosen on training validation by threshold Brier",
    "exact-threshold Higher/Lower/push probabilities","NBA context from reconciled ESPN games (games before the target only)","headline: re-centred toward the offered line (k fitted on calibration rows), then calibration on 300 rows over 3 days"],
   inherited:"challenger v3 development decisions (line-anchored headline, availability and head-to-head excluded, discretized normal for negative outcomes)",
   added:["NBA shot-zone profile vs opponent zone defense (efficiency and attempt mix)","NBA usage trend","NBA starter-status shift","NBA pace","NHL opponent team save percentage","NHL power-play exposure (player PP share x opponent penalties)","NFL offensive snap-share trend (nflverse snap counts)"]},
  rule:"Development results come from slates already inspected and are not a test. Only the prospective reserve, scored by the v4 source frozen when it opened, can support a claim, after 10 slates and 300 rows.",
  development:devCut?{...split(rows,idx,finals,devCut,nba,nfl),label:"development evidence (rolling cut already inspected)"}:null,reserve:null};
 if(reserve&&/^\d{4}-\d{2}-\d{2}$/.test(reserve.opensFrom??"")){
  const intact=!!reserve.frozenRevision&&reserve.frozenRevision===reserve.currentRevision,r=split(rows,idx,finals,reserve.opensFrom,nba,nfl);
  out.reserve={opensFrom:reserve.opensFrom,frozenRevision:reserve.frozenRevision,currentRevision:reserve.currentRevision??null,untouched:intact,
   status:!intact?"challenger_changed_after_reserve_opened_development_evidence_only":r.rows.holdout?"collecting_untouched_slates":"awaiting_first_graded_reserve_slate",
   gateSampleSufficient:r.holdoutSlates>=10&&r.rows.tripleScored>=300,...r};
 }
 return out;
}
function validatePublic(x){
 if(x?.kind!==KIND||x.modelApproved!==false||x.promotionEligible!==false||x.paidRequests!==0||x.frozenRevisions?.v1!=="bfc753a139e7ba6e"||x.frozenRevisions?.v2!=="137b7706d58d6b6d"||x.frozenRevisions?.v3!=="15388355475c7ef7"||
  /"(playerId|eventId|offerId|player)"/.test(JSON.stringify(x)))throw Error("challenger_v4_contract");
 return true;
}
module.exports={KIND,MODELS,V4_FILES,applyV4:applyV3,scoreV4:scoreV3,evaluateV4,validatePublic};
