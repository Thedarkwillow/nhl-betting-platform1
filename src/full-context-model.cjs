"use strict";
// Integrated full-context model: one learned model per sport combining every available context component.
// Inputs are the log-odds of each component probability (computed elsewhere from finals available before the
// freeze clock), a missing indicator per component, sample size, and market intercepts. Weights are learned jointly by
// L2-regularized logistic regression on training slates only, so correlated components share credit rather than
// being double counted. The penalty is chosen on an inner chronological split of the training window. Uncertainty is
// the spread of predictions across bootstrap refits. Ablations refit without each component group.
const finite=Number.isFinite,clamp=p=>Math.min(0.99,Math.max(0.01,p));
const logit=p=>Math.log(clamp(p)/(1-clamp(p))),sig=x=>1/(1+Math.exp(-x));

// Component groups. A group is one context source; ablation removes the whole group.
const GROUPS={
 currentModel:["champion"],
 thresholdHitRate:["historicalFrequency"],
 seasonDistribution:["distribution"],
 recentForm:["recentForm"],
 opponentDefense:["matchupAdjusted"],
 workload:["workloadAdjusted"],
 workloadShare:["workloadShare","workloadShareOpponent"],
 rest:["restAdjusted"],
 nhlSpecialTeams:["specialTeamsExposure"],
 defenseVsPosition:["positionShadow"],
 teamMatchup:["teamMatchupShadow"],
 nflWeather:["weatherShadow"],
 rushEfficiency:["rushEfficiencyShadow"],
 nbaShotZone:["shotZoneShadow"]
};
const COMPONENTS=Object.values(GROUPS).flat();
const MIN_TRAIN=150,MIN_MARKET_ROWS=30,LAMBDAS=[0.3,1,3,10,30,100];

// Feature design for one row given the active components and market list.
function design(r,components,markets){
 const x=[1];
 for(const c of components){const p=r.c[c];const ok=finite(p);x.push(ok?logit(p):0,ok?0:1);}
 x.push(Math.log1p(Math.max(0,r.c.priorGames??0))/4);
 for(const m of markets)x.push(r.market===m?1:0);
 return x;
}
// Penalized IRLS (Newton). The intercept is not penalized.
function fitLogistic(X,y,lambda,{iters=30}={}){
 const d=X[0].length;let w=new Array(d).fill(0);
 for(let it=0;it<iters;it++){
  const g=new Array(d).fill(0),H=Array.from({length:d},()=>new Array(d).fill(0));
  for(let i=0;i<X.length;i++){const xi=X[i];let z=0;for(let j=0;j<d;j++)z+=w[j]*xi[j];const p=sig(z),s=p*(1-p),e=p-y[i];
   for(let j=0;j<d;j++){if(!xi[j])continue;g[j]+=e*xi[j];const a=s*xi[j];for(let k=j;k<d;k++)if(xi[k])H[j][k]+=a*xi[k];}}
  for(let j=0;j<d;j++){for(let k=0;k<j;k++)H[j][k]=H[k][j];if(j){g[j]+=lambda*w[j];H[j][j]+=lambda;}else H[0][0]+=1e-6;}
  const step=solve(H,g);if(!step)break;let mx=0;for(let j=0;j<d;j++){w[j]-=step[j];mx=Math.max(mx,Math.abs(step[j]));}
  if(mx<1e-7)break;
 }
 return w;
}
function solve(A,b){
 const n=b.length,M=A.map((r,i)=>[...r,b[i]]);
 for(let c=0;c<n;c++){let p=c;for(let r=c+1;r<n;r++)if(Math.abs(M[r][c])>Math.abs(M[p][c]))p=r;
  if(Math.abs(M[p][c])<1e-12)return null;[M[c],M[p]]=[M[p],M[c]];
  for(let r=0;r<n;r++){if(r===c)continue;const f=M[r][c]/M[c][c];if(!f)continue;for(let k=c;k<=n;k++)M[r][k]-=f*M[c][k];}}
 return M.map((r,i)=>r[n]/r[i]);
}
const predict=(w,x)=>{let z=0;for(let j=0;j<w.length;j++)z+=w[j]*x[j];return sig(z);};
const brier=(ps,ys)=>ps.reduce((s,p,i)=>s+(clamp(p)-ys[i])**2,0)/ps.length;

// Components with enough coverage in the training rows to be estimable.
function activeComponents(train,components){return components.filter(c=>train.filter(r=>finite(r.c[c])).length>=30);}
function marketsOf(train){const n=new Map();for(const r of train)n.set(r.market,(n.get(r.market)??0)+1);return [...n].filter(([,k])=>k>=MIN_MARKET_ROWS).map(([m])=>m).sort();}

function chooseLambda(train,components,markets){
 const slates=[...new Set(train.map(r=>r.slate))].sort();
 const cut=slates[Math.max(1,Math.floor(slates.length*0.75))];
 const a=train.filter(r=>r.slate<cut),b=train.filter(r=>r.slate>=cut);
 if(a.length<MIN_TRAIN/2||b.length<20)return {lambda:10,innerBrier:null,inner:"insufficient_inner_split"};
 let best={lambda:10,innerBrier:Infinity};
 for(const l of LAMBDAS){const w=fitLogistic(a.map(r=>design(r,components,markets)),a.map(r=>r.y),l);
  const bb=brier(b.map(r=>predict(w,design(r,components,markets))),b.map(r=>r.y));if(bb<best.innerBrier-1e-12)best={lambda:l,innerBrier:bb};}
 return best;
}
function fitSport(train,components){
 const active=activeComponents(train,components),markets=marketsOf(train);
 const lam=chooseLambda(train,active,markets);
 const w=fitLogistic(train.map(r=>design(r,active,markets)),train.map(r=>r.y),lam.lambda);
 return {components:active,markets,lambda:lam.lambda,innerBrier:lam.innerBrier,w};
}

// Bootstrap refits (resampling whole training slates) give a predictive spread per row.
function bootstrapSpread(train,model,rows,{reps=20,seed=20261207}={}){
 let s=seed;const rnd=()=>{s=(s*1103515245+12345)%2147483648;return s/2147483648;};
 const slates=[...new Set(train.map(r=>r.slate))],bySlate=new Map(slates.map(k=>[k,train.filter(r=>r.slate===k)]));
 const preds=rows.map(()=>[]);
 for(let b=0;b<reps;b++){
  const sample=[];for(let i=0;i<slates.length;i++)sample.push(...bySlate.get(slates[Math.floor(rnd()*slates.length)]));
  if(sample.length<MIN_TRAIN/2)continue;
  const w=fitLogistic(sample.map(r=>design(r,model.components,model.markets)),sample.map(r=>r.y),model.lambda,{iters:15});
  rows.forEach((r,i)=>preds[i].push(predict(w,design(r,model.components,model.markets))));
 }
 return preds.map(p=>{if(p.length<5)return null;const m=p.reduce((a,b)=>a+b,0)/p.length;return Math.sqrt(p.reduce((a,b)=>a+(b-m)**2,0)/(p.length-1));});
}

// Fit per sport on training rows, attach r.c.fullContext and r.c.fullContextSd to every row, and ablate on holdout.
function applyFullContext(rows,train,holdout,{bootstrapReps=20}={}){
 const out={method:{inputs:"log-odds of each context component plus a missing indicator, log prior games, market intercepts (markets with at least "+MIN_MARKET_ROWS+" training rows)",
   fit:"L2-regularized logistic regression on training slates only; penalty chosen from "+LAMBDAS.join(", ")+" on an inner chronological split (last quarter of training slates)",
   uncertainty:"standard deviation of predictions across "+bootstrapReps+" slate-bootstrap refits",
   ablation:"refit without one component group at the chosen penalty; holdout Brier change versus the full model (positive means the group helped)",
   minimumTrainingRows:MIN_TRAIN},bySport:{}};
 for(const sport of [...new Set(rows.map(r=>r.sport))]){
  const tr=train.filter(r=>r.sport===sport),ho=holdout.filter(r=>r.sport===sport),all=rows.filter(r=>r.sport===sport);
  if(tr.length<MIN_TRAIN){out.bySport[sport]={status:"insufficient_training_rows",trainRows:tr.length};continue;}
  const model=fitSport(tr,COMPONENTS);
  for(const r of all)r.c.fullContext=predict(model.w,design(r,model.components,model.markets));
  const sd=bootstrapSpread(tr,model,ho,{reps:bootstrapReps});ho.forEach((r,i)=>{if(finite(sd[i]))r.c.fullContextSd=sd[i];});
  // Coefficients are reported per component on the log-odds scale (missing indicators omitted for brevity).
  const coef={intercept:round(model.w[0])};model.components.forEach((c,i)=>coef[c]=round(model.w[1+2*i]));coef.logPriorGames=round(model.w[1+2*model.components.length]);
  const coverage=Object.fromEntries(model.components.map(c=>[c,{train:tr.filter(r=>finite(r.c[c])).length,holdout:ho.filter(r=>finite(r.c[c])).length}]));
  const base=ho.length?brier(ho.map(r=>r.c.fullContext),ho.map(r=>r.y)):null;
  const ablation={};
  if(ho.length)for(const [g,cs] of Object.entries(GROUPS)){
   const keep=model.components.filter(c=>!cs.includes(c));if(keep.length===model.components.length)continue;
   const w=fitLogistic(tr.map(r=>design(r,keep,model.markets)),tr.map(r=>r.y),model.lambda);
   const b=brier(ho.map(r=>predict(w,design(r,keep,model.markets))),ho.map(r=>r.y));
   ablation[g]={holdoutBrierWithout:round(b),helpsBy:round(b-base)};
  }
  const sds=ho.map(r=>r.c.fullContextSd).filter(finite);
  out.bySport[sport]={status:"fitted",trainRows:tr.length,holdoutRows:ho.length,lambda:model.lambda,innerBrier:model.innerBrier===null?null:round(model.innerBrier),
   components:model.components,markets:model.markets,coefficients:coef,coverage,holdoutBrier:base===null?null:round(base),ablation,
   uncertainty:sds.length?{rows:sds.length,medianSd:round(sds.sort((a,b)=>a-b)[Math.floor(sds.length/2)]),maxSd:round(Math.max(...sds))}:null};
 }
 return out;
}
const round=x=>Math.round(x*10000)/10000;
module.exports={GROUPS,COMPONENTS,design,fitLogistic,fitSport,applyFullContext,bootstrapSpread};
