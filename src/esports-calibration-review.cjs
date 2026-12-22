"use strict";
// Calibration review of frozen esports kill forecasts against their graded original lines (research only).
// Input rows are prospective, graded, non-push offers with the probability frozen before the match. Nothing here changes a
// frozen forecast, a grade or a published model. Output is aggregate only: no player, team, match or offer identifiers.
//
// Challengers are fixed before evaluation (constants below) and never tuned on these outcomes:
//   lineBlend50   the mean moved halfway to the offered line, same frozen dispersion
//   lineBlend75   the mean moved three quarters of the way to the offered line, same frozen dispersion
//   walkForward   two-parameter logistic recalibration fitted only on matches that started at least RESULT_LAG_HOURS
//                 before the forecast being scored; its prior is "no change", so with no history it equals the frozen model
// Rows from one match are correlated (same series, repeated lines), so every interval resamples whole matches.
const C=require("./esports-cod-offers.cjs");
const KIND="esports_calibration_review_v1";
const FIXED={resultLagHours:6,priorSdIntercept:0.5,priorSdSlope:0.5,bootstrapDraws:2000,minMatchesForInterval:10,minBinRows:20,clamp:0.001,
 bins:[0,0.35,0.45,0.5,0.55,0.65,1]};
const finite=x=>typeof x==="number"&&Number.isFinite(x);
const r4=v=>finite(v)?Math.round(v*1e4)/1e4:null;
const clamp=p=>Math.min(1-FIXED.clamp,Math.max(FIXED.clamp,p));
const logit=p=>Math.log(clamp(p)/(1-clamp(p))),expit=z=>1/(1+Math.exp(-z));
// Probability of higher given no push; null when the frozen forecast has no usable probability.
function pOf(f){return f&&finite(f.pHigher)&&finite(f.pLower)&&f.pHigher+f.pLower>0?clamp(f.pHigher/(f.pHigher+f.pLower)):null;}
function blend(f,line,w){const m=(1-w)*f.mean+w*line,s=C.sides(m,f.alpha,line);return clamp(s.pHigher/(s.pHigher+s.pLower));}

// MAP logistic fit of y on a + b*logit(p) with a ~ N(0, sd) and b ~ N(1, sd). Newton steps on a strictly concave target.
function fitLogistic(rows){
 let a=0,b=1;const pa=1/FIXED.priorSdIntercept**2,pb=1/FIXED.priorSdSlope**2;
 for(let it=0;it<50;it++){let ga=-pa*a,gb=-pb*(b-1),haa=pa,hab=0,hbb=pb;
  for(const r of rows){const x=logit(r.p),q=expit(a+b*x),d=r.y-q,w=q*(1-q);ga+=d;gb+=d*x;haa+=w;hab+=w*x;hbb+=w*x*x;}
  const det=haa*hbb-hab*hab,da=(hbb*ga-hab*gb)/det,db=(haa*gb-hab*ga)/det;a+=da;b+=db;if(Math.abs(da)+Math.abs(db)<1e-10)break;}
 return {a,b};
}
// Every row is recalibrated from matches whose result was already available when that row was forecast.
function walkForward(rows){
 const lag=FIXED.resultLagHours*3600000,cache=new Map();
 return rows.map(r=>{let f=cache.get(r.t);if(!f){const past=rows.filter(x=>x.startMs+lag<=r.t);f={...fitLogistic(past),n:past.length};cache.set(r.t,f);}
  return {p:clamp(expit(f.a+f.b*logit(r.p))),trained:f.n};});
}
function clusters(rows){const m=new Map();rows.forEach((r,i)=>(m.get(r.matchId)??m.set(r.matchId,[]).get(r.matchId)).push(i));return [...m.values()];}
// Mean of per-row values with a 95% interval from resampling whole matches.
function interval(rows,value,seed=11){
 const cl=clusters(rows),v=rows.map(value),n=v.length,mean=n?v.reduce((s,x)=>s+x,0)/n:null;
 if(cl.length<FIXED.minMatchesForInterval)return {mean:r4(mean),ci95:null};
 const sums=cl.map(c=>[c.reduce((s,i)=>s+v[i],0),c.length]);let st=seed>>>0;const rnd=()=>{st=(st*1664525+1013904223)>>>0;return st/4294967296;};
 const draws=[];for(let k=0;k<FIXED.bootstrapDraws;k++){let s=0,c=0;for(let j=0;j<sums.length;j++){const x=sums[Math.floor(rnd()*sums.length)];s+=x[0];c+=x[1];}draws.push(s/c);}
 draws.sort((x,y)=>x-y);const at=q=>draws[Math.min(draws.length-1,Math.floor(q*draws.length))];
 return {mean:r4(mean),ci95:[r4(at(0.025)),r4(at(0.975))]};
}
const sq=(p,y)=>(p-y)**2,ll=(p,y)=>-(y?Math.log(p):Math.log(1-p));
function scoreOf(rows,p){const n=rows.length;let b=0,l=0,c=0;rows.forEach((r,i)=>{b+=sq(p[i],r.y);l+=ll(p[i],r.y);if((p[i]>=0.5)===(r.y===1))c++;});
 return {brier:r4(b/n),logLoss:r4(l/n),hitRate:r4(c/n)};}
function reliability(rows){
 const out=[];for(let i=0;i+1<FIXED.bins.length;i++){const lo=FIXED.bins[i],hi=FIXED.bins[i+1],x=rows.filter(r=>r.p>=lo&&(r.p<hi||(hi===1&&r.p<=1)));
  if(x.length<FIXED.minBinRows){out.push({from:lo,to:hi,rows:x.length,status:"too_few_rows"});continue;}
  out.push({from:lo,to:hi,rows:x.length,matches:clusters(x).length,forecast:r4(x.reduce((s,r)=>s+r.p,0)/x.length),observed:r4(x.reduce((s,r)=>s+r.y,0)/x.length)});}
 return out;
}
// A predictor "beats" a reference only when the whole match-clustered interval of its Brier difference is below zero.
const verdict=d=>!d.ci95?"too_few_matches":d.ci95[1]<0?"better":d.ci95[0]>0?"worse":"no_clear_difference";
function review(input){
 const rows=[];let unusable=0;
 for(const q of input){if(q.outcome!=="higher"&&q.outcome!=="lower")continue;const f=q.forecast?.model,p=pOf(f);
  if(p===null||!finite(f.mean)||!finite(f.alpha)||!finite(q.actual)||!finite(q.t)||!finite(q.startMs)||q.matchId==null){unusable++;continue;}
  rows.push({t:q.t,startMs:q.startMs,matchId:q.matchId,line:q.line,y:q.outcome==="higher"?1:0,actual:q.actual,p,f,all:q.forecast});}
 rows.sort((x,y)=>x.t-y.t||x.startMs-y.startMs);
 const out={rows:rows.length,matches:clusters(rows).length,unusableRows:unusable};if(!rows.length)return {...out,status:"no_rows"};
 const n=rows.length,wf=walkForward(rows);
 out.observedHigherRate=r4(rows.reduce((s,r)=>s+r.y,0)/n);out.meanForecastHigher=r4(rows.reduce((s,r)=>s+r.p,0)/n);
 // Kills: positive modelBias means the model expects more kills than were scored; the same for the offered line.
 out.modelBiasKills=interval(rows,r=>r.f.mean-r.actual);out.lineBiasKills=interval(rows,r=>r.line-r.actual);
 out.modelAbsoluteError=r4(rows.reduce((s,r)=>s+Math.abs(r.f.mean-r.actual),0)/n);out.lineAbsoluteError=r4(rows.reduce((s,r)=>s+Math.abs(r.line-r.actual),0)/n);
 out.absoluteErrorModelMinusLine=interval(rows,r=>Math.abs(r.f.mean-r.actual)-Math.abs(r.line-r.actual));
 const fit=fitLogistic(rows);out.calibrationFit={intercept:r4(fit.a),slope:r4(fit.b),note:"in-sample description; 0 and 1 are perfect; not used for any score"};
 out.reliability=reliability(rows);
 const P={frozenModel:rows.map(r=>r.p),lineBlend50:rows.map(r=>blend(r.f,r.line,0.5)),lineBlend75:rows.map(r=>blend(r.f,r.line,0.75)),walkForward:wf.map(x=>x.p)};
 out.walkForwardTrainedRows={none:wf.filter(x=>!x.trained).length,median:wf.map(x=>x.trained).sort((a,b)=>a-b)[Math.floor(n/2)]};
 out.scores={constantHalf:{brier:0.25,logLoss:r4(Math.LN2)}};out.comparisons={};
 for(const [k,p] of Object.entries(P)){const vHalf=interval(rows.map((r,i)=>({...r,i})),r=>sq(p[r.i],r.y)-0.25);out.scores[k]=scoreOf(rows,p);
  out.comparisons[k]={brierMinusConstantHalf:{...vHalf,verdict:verdict(vHalf)}};
  if(k!=="frozenModel"){const v=interval(rows.map((r,i)=>({...r,i})),r=>sq(p[r.i],r.y)-sq(r.p,r.y));out.comparisons[k].brierMinusFrozenModel={...v,verdict:verdict(v)};}}
 // Baselines frozen with the forecast, compared on the rows where they exist.
 out.baselines={};for(const k of ["recentAverage","leagueAverage","historicalFrequency"]){const x=rows.map(r=>({...r,b:pOf(r.all?.[k])})).filter(r=>r.b!==null);if(!x.length)continue;
  const v=interval(x,r=>sq(r.p,r.y)-sq(r.b,r.y));out.baselines[k]={rows:x.length,...scoreOf(x,x.map(r=>r.b)),frozenModelMinusBaseline:{...v,verdict:verdict(v)}};}
 return out;
}
function validatePublic(x){
 if(x?.kind!==KIND||x.researchOnly!==true||x.modelApproved!==false||x.promotionEligible!==false||x.paidRequests!==0||
  /"(matchId|playerId|player|teamId|oppId|playerTag|offerKey|projectionId)"/.test(JSON.stringify(x)))throw Error("esports_calibration_review_contract");
 return true;
}
module.exports={KIND,FIXED,pOf,blend,fitLogistic,walkForward,interval,reliability,review,validatePublic};
