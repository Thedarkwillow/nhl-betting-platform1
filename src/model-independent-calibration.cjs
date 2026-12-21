"use strict";
// Past-only per-exact-revision calibration research. No tuned method
// selection, no retrospective probabilities treated as issued predictions.
const {compareByGame}=require("../scripts/prospective-game-comparison.cjs");
const TRAIN={rows:300,games:30,slates:20},HOLD={rows:300,games:30,slates:10};
const validP=x=>Number.isFinite(x)&&x>=0&&x<=1,mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const clip=x=>Math.min(.995,Math.max(.005,x)),logit=p=>Math.log(clip(p)/(1-clip(p))),sigmoid=z=>1/(1+Math.exp(-Math.max(-30,Math.min(30,z))));
const dimensions=xs=>({rows:xs.length,games:new Set(xs.map(x=>x.game)).size,slates:new Set(xs.map(x=>x.slate)).size});
const meets=(c,g)=>Object.keys(g).every(k=>c[k]>=g[k]);
const valid=r=>r&&validP(r.p)&&validP(r.h)&&[0,1].includes(r.y)&&typeof r.game==="string"&&r.game&&typeof r.key==="string"&&r.key&&
 typeof r.slate==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(r.slate)&&[r.asOf,r.readback,r.start,r.final].every(Number.isFinite)&&r.asOf<=r.readback&&r.readback<r.start-900000&&r.start<r.final&&
 Array.isArray(r.sides)&&r.sides.length>0&&r.sides.every(x=>["Higher","Lower"].includes(x));
function dedup(rows){
 const map=new Map();
 for(const r of rows.filter(valid)){
  const old=map.get(r.key);
  if(!old||r.asOf<old.asOf||r.asOf===old.asOf&&r.readback<old.readback){map.set(r.key,{...r,conflict:false});continue;}
  if(r.asOf===old.asOf&&r.readback===old.readback&&(r.p!==old.p||r.y!==old.y||r.h!==old.h||r.start!==old.start||JSON.stringify([...r.sides].sort())!==JSON.stringify([...old.sides].sort())))old.conflict=true;
 }
 return [...map.values()].filter(x=>!x.conflict);
}
function fit(rows){
 if(!meets(dimensions(rows),TRAIN)||new Set(rows.map(r=>r.y)).size!==2)return null;
 const by=new Map();for(const r of rows){const a=by.get(r.game)??[];a.push(r);by.set(r.game,a);}
 const games=by.size,data=[...by.values()].flatMap(a=>a.map(r=>({x:logit(r.p),y:r.y,w:1/games/a.length}))),c=[0,1];
 // Fixed regularization and deterministic optimizer inherited from the
 // existing public Platt study; no parameter search on holdout outcomes.
 for(let i=0;i<350;i++){
  let g0=0,g1=0;for(const {x,y,w} of data){const e=w*(sigmoid(c[0]+c[1]*x)-y);g0+=e;g1+=e*x;}
  c[0]-=.045*(g0+.2*c[0]);c[1]-=.045*(g1+.2*(c[1]-1));
 }
 return c[1]>0&&c.every(x=>Number.isFinite(x)&&Math.abs(x)<=15)?c:null;
}
const apply=(p,c)=>sigmoid(c[0]+c[1]*logit(p));
function reliability(rows,field,confidence=false){
 const bins=new Map();let total=0;
 for(const r of rows){
  let p=r[field],y=r.y;
  if(confidence){
   const side=p>.5?"Higher":p<.5?"Lower":null;if(!side||!r.sides.includes(side))continue;
   y=Number(y===Number(side==="Higher"));p=Math.max(p,1-p);
  }
  const bin=Math.min(9,Math.floor(p*10)),b=bins.get(bin)??{n:0,p:0,y:0};b.n++;b.p+=p;b.y+=y;bins.set(bin,b);total++;
 }
 const buckets=[...bins].sort((a,b)=>a[0]-b[0]).map(([bin,v])=>({bin,n:v.n,meanProbability:v.p/v.n,observed:v.y/v.n}));
 return {rows:total,ece:total?buckets.reduce((s,b)=>s+b.n*Math.abs(b.meanProbability-b.observed),0)/total:null,buckets};
}
function evaluate(rows,{asOf=Date.now()}={}){
 const xs=dedup(rows).filter(x=>x.final<asOf),bySlate=new Map();
 for(const r of xs){const q=bySlate.get(r.slate)??[];q.push(r);bySlate.set(r.slate,q);}
 const days=[...bySlate.keys()].sort(),out=[],fits=[],counts={insufficientTraining:0,unfittable:0};
 for(const slate of days){
  const test=bySlate.get(slate),cut=Math.min(...test.map(r=>r.asOf)),blocked=new Set(test.map(r=>r.game));
  // A training grade must actually have been known before the earliest
  // held-out quote, even if it belongs to an earlier Pacific game date.
  const earlier=xs.filter(r=>r.slate<slate&&r.final<cut&&r.readback<cut&&!blocked.has(r.game));
  const size=dimensions(earlier);if(!meets(size,TRAIN)){counts.insufficientTraining++;continue;}
  const c=fit(earlier);if(!c){counts.unfittable++;continue;}
  fits.push({slate,fitBefore:new Date(cut).toISOString(),training:size});
  out.push(...test.map(r=>({...r,calibrated:apply(r.p,c)})));
 }
 const eligible=xs.filter(r=>r.final<asOf&&r.readback<asOf),proposed=fit(eligible),training=dimensions(eligible),holdout=dimensions(out);
 const compare=base=>compareByGame(out.map(r=>({gameId:r.game,candidate:r.calibrated,benchmark:r[base],outcome:r.y})));
 const raw=compare("p"),historical=compare("h"),rawReliability=reliability(out,"p"),calibratedReliability=reliability(out,"calibrated"),rawConfidence=reliability(out,"p",true),calibratedConfidence=reliability(out,"calibrated",true);
 const ample=meets(holdout,HOLD),improved=ample&&[raw,historical].every(x=>x.delta.brier<0&&x.delta.logLoss<0&&x.uncertainty.brier?.[1]<0)&&calibratedReliability.ece<=.05;
 return {kind:"chronological_exact_revision_platt_research_v1",researchOnly:true,modelApproved:false,calibratedProbabilityApproved:false,
  available:dimensions(xs),gates:{training:TRAIN,holdout:HOLD,maxEce:.05},heldOut:holdout,fitSlates:fits,notFittedSlates:counts,
  status:!ample?"insufficient_independent_holdout":improved?"independent_review_required":"improvement_not_established",
  comparison:out.length?{againstRaw:raw,againstHistorical:historical,rawReliability,calibratedReliability,rawConfidence,calibratedConfidence}:null,
  // This fit is a prospective candidate only, not applied to an earlier
  // forecast or approved for publication. No fitting until actual gates.
  prospectiveFit:proposed?{fitAt:new Date(asOf).toISOString(),training,coefficients:proposed,approved:false}:null};
}
module.exports={TRAIN,HOLD,dedup,fit,evaluate,apply};
