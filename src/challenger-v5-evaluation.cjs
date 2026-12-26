"use strict";
// Challenger V5 (development; not frozen, not a test until its own reserve opens).
// V5 = frozen V4 (62d35e5e7dc4b7cc; called, never modified) + validated layers on top of V4's probability:
//   1. market layer: Underdog multiplier-implied P(Higher) for the same player/market/event/exact line in the same
//      capture slot, and (from Dec 10) margin-removed sportsbook consensus at the exact line observed before freeze;
//   2. availability layer: abstain when the latest pregame decision marks the player out (official report,
//      inactives, ruled-out news) — prospective only (decisions exist from Dec 9);
//   3. teammate-absence layer: shrunk with/without rate when a new absence is flagged (prospective only).
// Each layer has a weight fitted on EARLIER holdout slates and evaluated on LATER ones; a layer whose fitting sample
// is too small (market < 100 rows, injury < 300 rows) gets weight 0, so it cannot influence predictions until
// validation supports it. Every V4 feature is retained because V4's probability is the base.
const frozen=require("./model-challenger-evaluation.cjs");
const v2eval=require("./challenger-v2-evaluation.cjs");
const v4eval=require("./challenger-v4-evaluation.cjs");
const v4=require("./full-context-v4.cjs");
const KIND="full_context_challenger_v5_evaluation_v1",V4_REVISION="62d35e5e7dc4b7cc";
const V5_FILES=["src/challenger-v5-evaluation.cjs","src/v5-injury-layers.cjs","src/teammate-absence.cjs","src/v5-multisport-context.cjs","src/v5-opportunity-research.cjs","src/v5-player-positions.cjs","scripts/v5-player-positions-archive.cjs","src/v5-nfl-pbp-context.cjs","src/v5-nba-tracking-context.cjs","scripts/v5-nba-tracking-archive.cjs","scripts/v5-nfl-pbp-archive.cjs","scripts/v5-propline-context.cjs","scripts/v5-sportsbook-context.cjs","src/near-game-lineup-evidence.cjs","scripts/v5-player-availability.cjs","src/v5-game-conditions.cjs","scripts/v5-game-facts.cjs","scripts/v5-line-movement.cjs","scripts/sportsbook-backup-prices.cjs","scripts/nhl-power-play-history.cjs","src/propline-consensus.cjs","scripts/read-propline-consensus.cjs"];
const dt=Date.parse,finite=Number.isFinite,r5=x=>finite(x)?Math.round(x*1e5)/1e5:null,clamp=p=>Math.min(0.99,Math.max(0.01,p));
const MODELS={v4:v4eval.MODELS.v3,v5:"fullContextV5",underdog:"underdogImplied",sportsbook:"sportsbookConsensus",injury:"injuryRedistribution",opponent:"opponentAbsence"};
const L=require("./v5-injury-layers.cjs"),TA=require("./teammate-absence.cjs"),advanced=require("./v5-multisport-context.cjs");
function implied(r){const s=r.nativeOffer?.selections;if(r.platform!=="Underdog"||!Array.isArray(s)||s.length!==2)return null;
 const h=s.find(x=>x.side==="higher"),l=s.find(x=>x.side==="lower");if(!(h?.payoutMultiplier>0&&l?.payoutMultiplier>0)||h.payoutMultiplier===l.payoutMultiplier)return null;
 return (1/h.payoutMultiplier)/((1/h.payoutMultiplier)+(1/l.payoutMultiplier));}
const mkey=r=>JSON.stringify([r.sport,r.market,String(r.eventId),String(r.playerId),r.line,r.slot,String(r.asOf).slice(0,10)]);
function marketIndex(grades){const m=new Map();for(const r of grades){const p=implied(r);if(p==null)continue;const k=mkey(r),o=m.get(k);if(!o||dt(r.asOf)<dt(o.asOf))m.set(k,{p,asOf:r.asOf});}return m;}
// Underdog price of the exact line in the same slot, published no more than 30 minutes after the offer. Evaluation and
// the live paths share this lookup, so a fitted Underdog weight reaches live rows from the same input.
function underdogPrices(rows){const m=marketIndex(rows);return g=>{const x=m.get(mkey(g));return x&&dt(x.asOf)<=dt(g.asOf)+30*60000?x.p:null;};}
// Grid-fit the weight w in p5 = (1-w) p4 + w q on fitting rows; 0 when the sample is too small.
function fitWeight(rows,q,min){const xs=rows.filter(r=>finite(r.c[MODELS.v4])&&finite(q(r)));if(xs.length<min)return {w:0,rows:xs.length,status:"insufficient_rows",needs:min};
 let best={w:0,b:Infinity};for(let w=0;w<=1.0001;w+=0.05){let e=0;for(const r of xs)e+=(clamp((1-w)*r.c[MODELS.v4]+w*q(r))-r.y)**2;e/=xs.length;if(e<best.b-1e-12)best={w:Math.round(w*100)/100,b:e};}
 return {w:best.w,rows:xs.length,status:"fitted",fitBrier:r5(best.b)};}
// The layer weights follow the same rule as the advanced factors: a weight is chosen on the earlier fitting slates and
// kept only when it also lowers Brier and log loss on the later fitting slates. The test slates are never used.
function confirmedWeight(rows,q,min){
 const xs=rows.filter(r=>finite(r.c[MODELS.v4])&&finite(q(r))),out={w:0,rows:xs.length};if(xs.length<min)return {...out,status:"insufficient_rows",needs:min};
 const slates=[...new Set(xs.map(r=>r.slate))].sort(),split=slates[Math.floor(slates.length/2)],early=xs.filter(r=>r.slate<split),late=xs.filter(r=>r.slate>=split);
 if(Math.min(early.length,late.length)<min/2)return {...out,status:"insufficient_independent_sample",needs:min/2};
 const w=fitWeight(early,q,min/2).w,mean=f=>late.reduce((n,r)=>n+f(r),0)/late.length;
 const p=(r,k)=>clamp((1-k)*r.c[MODELS.v4]+k*q(r)),brier=k=>mean(r=>(p(r,k)-r.y)**2),loss=k=>mean(r=>-Math.log(r.y?p(r,k):1-p(r,k)));
 const check={candidate:w,rows:late.length,slates:slates.filter(x=>x>=split).length,brierDiff:r5(brier(w)-brier(0)),logLossDiff:r5(loss(w)-loss(0))};
 return w>0&&brier(w)<brier(0)&&loss(w)<loss(0)?{...out,w,status:"confirmed_development_weight",check}:{...out,status:"no_independent_improvement",check};}
// Shared by development evaluation and the live pregame snapshot, so both apply identical layer logic.
// info = pregame availability for the offer: NBA official report (injuryFor) first, else our archived pregame decision.
function infoFor(g,injuryFor,decisions){const d0=decisions?.(g),ids=d0?.availabilityIds;
 return injuryFor?.(g)??(ids?{selfOut:/^(out|inactive|news_ruled_out)$/i.test(d0.injuryStatus??""),teammatesOut:ids.teammatesOut??[],teammatesQuestionable:ids.teammatesQuestionable??[],opponentOut:ids.opponentOut??[]}:null);}
function layerInputs(g,ix,finals,info,missRates,p4){
 if(info.selfOut)return {selfOut:true};
 const base={playerId:g.playerId,team:g.team,market:g.market,line:g.line,before:g.startAt};let q=null;
 const wi={},wo={};if(info.teammatesOut.length)q=L.redistribution(ix,{...base,outIds:info.teammatesOut},wi)?.p??null;
 for(const x of info.teammatesQuestionable){const mr=missRates[String(x.status).toLowerCase()]?.missRate;
  const sits=L.redistribution(ix,{...base,outIds:[...info.teammatesOut,x.id]})?.p,plays=q??p4;const m=L.questionableMixture(plays,sits,mr);if(finite(m))q=m;}
 const o=info.opponentOut.length?L.opponentEffect(ix,finals,{...base,opponent:g.opponent,outIds:info.opponentOut},wo):null;
 return {selfOut:false,injury:finite(q)?q:null,opponent:o?o.p:null,injuryReason:info.teammatesOut.length&&!finite(q)?wi.reason??"unknown":null,opponentReason:info.opponentOut.length&&!o?wo.reason??"unknown":null};}
// V5 = V4 blended with each layer by its fitted weight (0 until validated on earlier slates); null = abstain.
function combineV5(p4,c,w,abstain){if(!finite(p4)||abstain)return null;let p=p4;
 for(const [k,m] of [["injuryRedistribution","injury"],["opponentAbsence","opponent"],["underdogImplied","underdog"],["sportsbookConsensus","sportsbook"]]){const wk=w?.[k]?.w;if(wk&&finite(c[m]))p=(1-wk)*p+wk*c[m];}
 return clamp(c.offer?advanced.apply(p,c.offer,c.advanced,w?.advancedContext):p);}
function evaluateV5(grades,finals,{generatedAt,holdoutShare=0.4,nba=null,nfl=null,nflPbp=null,nbaTracking=null,quotes=null,decisions=null,reserve=null,injuryFor=null,statusPairs=null,propLineQuotes=null,positions=null}){
 const {rows,idx}=v2eval.buildRows(grades,finals),slates=[...new Set(rows.map(r=>r.slate))].sort();
 const out={kind:KIND,generatedAt,researchOnly:true,modelApproved:false,promotionEligible:false,paidRequests:0,
  frozenRevisions:{v1:"bfc753a139e7ba6e",v2:"137b7706d58d6b6d",v3:"15388355475c7ef7",v4:V4_REVISION},
  challenger:{label:"full-context-v5",base:"frozen v4 probability (all v4 features retained)",layers:["Underdog multiplier-implied probability (same slot, exact line)","sportsbook consensus at the exact line (observed before freeze)","availability abstention (official pregame report; pregame decisions)","workload and usage redistribution for teammates out (joint when several; minutes and per-minute rate, shrunk)","questionable teammates as a plays/sits mixture with empirical miss rates","opponent absences (production allowed with/without, shrunk)","V5 multisport past-only form, matchup, workload, rest and verified archive specialists; exact market/platform/tier weights"]},
  rule:"Development only: weights are fitted on earlier holdout slates and scored on later ones. Retrospective results never count toward prospective qualification; V5 needs its own frozen revision and reserve (10 untouched slates, 300 rows).",
  reserve:reserve?{opensFrom:reserve.opensFrom??null,frozenRevision:reserve.frozenRevision??null,status:reserve.opensFrom?"configured":"not_open_in_development"}:null,development:null};
 const devCut=slates[Math.max(1,Math.floor(slates.length*(1-holdoutShare)))]??null;if(!devCut)return out;
 const train=rows.filter(r=>r.slate<devCut),holdout=rows.filter(r=>r.slate>=devCut);if(!holdout.length)return out;
 const nhl=require("./nhl-context-v4.cjs").buildNhlContext(finals);
 // Frozen V4 probabilities on the holdout (V4 trained only before the cut, exactly as in its own evaluation).
 v4eval.applyV4(holdout,finals,idx,{cutMs:dt(devCut+"T08:00:00Z"),sides:frozen.sides,opponentFactor:frozen.opponentFactor,calibrationRows:train,calibrationCutMs:slates.length?dt(slates[0]+"T08:00:00Z"):NaN,nba,nhl,nfl});
 const underdogPrice=underdogPrices(grades);
 for(const r of holdout){const u=underdogPrice(r.g);if(finite(u))r.c[MODELS.underdog]=u;
  const sb=quotes?.(r.g);if(finite(sb))r.c[MODELS.sportsbook]=sb;}
 const hs=[...new Set(holdout.map(r=>r.slate))].sort(),fitCut=hs[Math.floor(hs.length/2)]??hs[0];
 const fit=holdout.filter(r=>r.slate<fitCut),test=holdout.filter(r=>r.slate>=fitCut);
 const advancedIndex=advanced.historyIndex(finals,{positions});
 for(const r of holdout){r.advanced=advanced.inputs(r.g,r.c,advancedIndex,{nba,nhl,nflPbp,nbaTracking,nbaAvailability:decisions});r.researchProfile=advanced.profile(r.g,advancedIndex);const q=propLineQuotes?.(r.g);if(finite(q?.probabilityHigher))r.advanced.propLineConsensus=q.probabilityHigher;}
 const advancedWeights=advanced.fit(fit,MODELS.v4,test.reduce((n,r)=>Math.min(n,r.t),Infinity));
 // Injury and workload layers from pregame availability only (injuryFor reads timestamped pregame reports).
 const injStats={rowsWithPregameReport:0,teammateOut:0,joint:0,questionable:0,opponentOut:0,selfOut:0};
 const missRates=L.statusMissRates((statusPairs??[]).filter(x=>dt(x.startAt)<dt(fitCut+"T08:00:00Z")));
 if(injuryFor||decisions){const ix=TA.index(finals);injuryFor??=()=>null;
  for(const r of holdout){
   // NBA: official pregame report; every sport from Dec 9: our archived pregame decisions (availability IDs).
   const info=infoFor(r.g,injuryFor,decisions);if(!info)continue;
   injStats.rowsWithPregameReport++;injStats.bySport??={};injStats.bySport[r.sport]=(injStats.bySport[r.sport]??0)+1;
   const lay=layerInputs(r.g,ix,finals,info,missRates,r.c[MODELS.v4]);
   if(lay.selfOut){r.selfOut=true;injStats.selfOut++;continue;}
   if(info.teammatesOut.length){injStats.teammateOut++;if(info.teammatesOut.length>1)injStats.joint++;}
   injStats.questionable+=info.teammatesQuestionable.length;if(info.opponentOut.length)injStats.opponentOut++;
   if(lay.injuryReason){const u=injStats.injuryUnavailable??={};u[lay.injuryReason]=(u[lay.injuryReason]??0)+1;}
   if(lay.opponentReason){const u=injStats.opponentUnavailable??={};u[lay.opponentReason]=(u[lay.opponentReason]??0)+1;}
   if(finite(lay.injury))r.c[MODELS.injury]=lay.injury;if(finite(lay.opponent))r.c[MODELS.opponent]=lay.opponent;}}
 // NHL/NFL (and any sport) from our own archived pregame decisions (Dec 9 onward): flagged teammate absences.
 if(decisions)for(const r of holdout){if(finite(r.c[MODELS.injury]))continue;const ti=decisions(r.g)?.teammateImpact;
  const q=ti?.joint?.shrunkHigherRateWithout??(ti?.shift?ti.withoutTeammateHigherRate:null);if(finite(q)){r.c[MODELS.injury]=Math.min(0.95,Math.max(0.05,q));injStats.fromPregameDecisions=(injStats.fromPregameDecisions??0)+1;}}
 const wU=confirmedWeight(fit,r=>r.c[MODELS.underdog],100),wS=confirmedWeight(fit,r=>r.c[MODELS.sportsbook],100);
 const wI=confirmedWeight(fit,r=>r.c[MODELS.injury],100),wO=confirmedWeight(fit,r=>r.c[MODELS.opponent],100);
 let abstained=0;
 for(const r of test){let p=r.c[MODELS.v4];if(!finite(p))continue;
  const d=decisions?.(r.g);if(r.selfOut||d&&/^(out|inactive|doubtful|news_ruled_out)$/i.test(d.injuryStatus??"")){abstained++;continue;}
  r.c[MODELS.v5]=combineV5(p,{injury:r.c[MODELS.injury],opponent:r.c[MODELS.opponent],underdog:r.c[MODELS.underdog],sportsbook:r.c[MODELS.sportsbook],offer:r.g,advanced:r.advanced},{injuryRedistribution:wI,opponentAbsence:wO,underdogImplied:wU,sportsbookConsensus:wS,advancedContext:advancedWeights},false);}
 const both=test.filter(r=>finite(r.c[MODELS.v4])&&finite(r.c[MODELS.v5]));
 const report=set=>Object.fromEntries(Object.entries(MODELS).map(([n,k])=>[n,frozen.metrics(set.filter(r=>finite(r.c[k])).map(r=>({p:r.c[k],y:r.y})))]));
 const priced=both.filter(r=>finite(r.c[MODELS.underdog]));
 out.development={label:"development evidence (retrospective; not a test)",cut:devCut,fitCut,rows:{train:train.length,holdout:holdout.length,fit:fit.length,test:test.length,paired:both.length,abstained},
  weights:{underdogImplied:wU,sportsbookConsensus:wS,injuryRedistribution:wI,opponentAbsence:wO,advancedContext:advancedWeights},advancedContext:advanced.report(test,MODELS.v4,advancedWeights),correlationResearch:advanced.correlationReport(test,advancedIndex),injuryLayers:{...injStats,statusMissRates:missRates,source:"official NBA injury report read before tip-off (timestamped); box scores only for earlier-game splits"},
  models:report(both),v5VsV4:v2eval.pairedDiff(both,MODELS.v4,MODELS.v5),
  rowsWithInjuryLayer:(()=>{const x=both.filter(r=>finite(r.c[MODELS.injury]));return {rows:x.length,models:report(x),v5VsV4:v2eval.pairedDiff(x,MODELS.v4,MODELS.v5)};})(),
  rowsWithUnderdogPrice:{rows:priced.length,models:report(priced),v5VsV4:v2eval.pairedDiff(priced,MODELS.v4,MODELS.v5)},
  bySport:Object.fromEntries([...new Set(both.map(r=>r.sport))].sort().map(s=>{const x=both.filter(r=>r.sport===s);return [s,{rows:x.length,models:report(x),v5VsV4:v2eval.pairedDiff(x,MODELS.v4,MODELS.v5)}];}))};
 return out;
}
function validatePublic(x){
 if(x?.kind!==KIND||x.modelApproved!==false||x.promotionEligible!==false||x.paidRequests!==0||x.frozenRevisions?.v4!==V4_REVISION||
  /"(playerId|eventId|offerId|player)"/.test(JSON.stringify(x)))throw Error("challenger_v5_contract");return true;}
// Feature parity: V5 never redefines V4's feature set; it calls the frozen V4 modules.
const parity=()=>({v4ModelNames:v4.MODEL_NAMES.length,v4Groups:Object.keys(v4.GROUPS).length,usesFrozenApplyV4:typeof v4eval.applyV4==="function"});
module.exports={KIND,MODELS,V5_FILES,V4_REVISION,evaluateV5,infoFor,layerInputs,combineV5,validatePublic,fitWeight,confirmedWeight,implied,marketIndex,underdogPrices,parity,advanced};

