"use strict";
// Standard-tier diagnosis and calibration research on graded forecasts (research only; never alters a frozen forecast).
//  - Brier decomposition (Murphy, 10 equal-width bins): reliability (lower is better), resolution (higher is better),
//    uncertainty (base rate only), so overconfidence and lack of discrimination are reported separately.
//  - Breakdown by sport, platform, market and selected direction, with mean stated probability versus observed rate.
//  - Calibration methods compared chronologically: every test slate is scored by a method fitted only on earlier slates
//    (expanding window, at least 150 fit rows): raw, global shrinkage, Platt, beta calibration, isotonic (pooled
//    adjacent violators), Platt by sport, hierarchical Platt by sport and market (shrunk to the sport fit), and Platt
//    fitted separately for Higher-leaning and Lower-leaning probabilities. Identical rows for every method.
const finite=Number.isFinite,clamp=p=>Math.min(1-1e-6,Math.max(1e-6,p)),logit=p=>Math.log(clamp(p)/(1-clamp(p))),sig=z=>1/(1+Math.exp(-z));
const pHigher=x=>x&&finite(x.higher)&&finite(x.lower)&&x.higher+x.lower>0?x.higher/(x.higher+x.lower):null;
const dedupeKey=r=>JSON.stringify([r.platform,r.sport,r.market,r.period,r.eventId,r.playerId,r.line,r.tier]);
const pacificDay=t=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Los_Angeles"}).format(new Date(t));
function rowsOf(grades,{tier="standard"}={}){
 const kept=new Map();
 for(const r of grades){if(r.outcome!=="higher"&&r.outcome!=="lower")continue;if((r.tier??"standard")!==tier)continue;const p=pHigher(r.probability);if(p===null)continue;
  const k=dedupeKey(r),o=kept.get(k);if(!o||Date.parse(r.asOf)<Date.parse(o.asOf))kept.set(k,{...r,p,y:r.outcome==="higher"?1:0,slate:pacificDay(Date.parse(r.asOf))});}
 return [...kept.values()].sort((a,b)=>a.slate<b.slate?-1:a.slate>b.slate?1:0);
}
const brier=rs=>rs.reduce((s,x)=>s+(x.q-x.y)**2,0)/rs.length;
const logLoss=rs=>rs.reduce((s,x)=>s-(x.y?Math.log(clamp(x.q)):Math.log(clamp(1-x.q))),0)/rs.length;
function decompose(rs,bins=10){
 const n=rs.length;if(!n)return null;const base=rs.reduce((s,x)=>s+x.y,0)/n,B=Array.from({length:bins},()=>({n:0,p:0,y:0}));
 for(const x of rs){const b=B[Math.min(bins-1,Math.floor(x.q*bins))];b.n++;b.p+=x.q;b.y+=x.y;}
 let rel=0,res=0;for(const b of B)if(b.n){const pm=b.p/b.n,om=b.y/b.n;rel+=b.n*(pm-om)**2;res+=b.n*(om-base)**2;}
 const r5=v=>Math.round(v*1e5)/1e5;return {n,brier:r5(brier(rs)),reliability:r5(rel/n),resolution:r5(res/n),uncertainty:r5(base*(1-base)),baseRate:r5(base)};
}
// Logistic regression on given features by Newton's method with a small ridge (stable for small samples).
function logistic(X,y,{l2=1e-3,iter=50}={}){
 const d=X[0].length;let w=new Array(d).fill(0);
 for(let it=0;it<iter;it++){const g=new Array(d).fill(0),H=Array.from({length:d},()=>new Array(d).fill(0));
  for(let i=0;i<X.length;i++){const p=sig(X[i].reduce((s,v,j)=>s+v*w[j],0)),e=p-y[i],v=p*(1-p);for(let j=0;j<d;j++){g[j]+=e*X[i][j];for(let k=0;k<d;k++)H[j][k]+=v*X[i][j]*X[i][k];}}
  for(let j=0;j<d;j++){g[j]+=l2*w[j];H[j][j]+=l2;}
  // solve H dw = g
  const A=H.map((r,i)=>[...r,g[i]]);for(let i=0;i<d;i++){let m=i;for(let r=i+1;r<d;r++)if(Math.abs(A[r][i])>Math.abs(A[m][i]))m=r;[A[i],A[m]]=[A[m],A[i]];if(Math.abs(A[i][i])<1e-12)return w;
   for(let r=0;r<d;r++)if(r!==i){const f=A[r][i]/A[i][i];for(let c=i;c<=d;c++)A[r][c]-=f*A[i][c];}}
  const dw=A.map((r,i)=>r[d]/r[i]);w=w.map((v,j)=>v-dw[j]);if(dw.every(v=>Math.abs(v)<1e-8))break;}
 return w;
}
const plattFit=fit=>{const w=logistic(fit.map(x=>[1,logit(x.p)]),fit.map(x=>x.y));return p=>sig(w[0]+w[1]*logit(p));};
const betaFit=fit=>{const w=logistic(fit.map(x=>[1,Math.log(clamp(x.p)),-Math.log(clamp(1-x.p))]),fit.map(x=>x.y));return p=>sig(w[0]+w[1]*Math.log(clamp(p))-w[2]*Math.log(clamp(1-p)));};
function isotonicFit(fit){
 const s=[...fit].sort((a,b)=>a.p-b.p),blocks=[];
 for(const x of s){blocks.push({lo:x.p,hi:x.p,sum:x.y,n:1});while(blocks.length>1&&blocks.at(-2).sum/blocks.at(-2).n>=blocks.at(-1).sum/blocks.at(-1).n){const b=blocks.pop(),a=blocks.pop();blocks.push({lo:a.lo,hi:b.hi,sum:a.sum+b.sum,n:a.n+b.n});}}
 // Shrink each block toward 0.5 with 10 pseudo-observations so tiny blocks cannot reach 0 or 1.
 const val=b=>(b.sum+5)/(b.n+10);
 return p=>{for(const b of blocks)if(p<=b.hi)return val(b);return val(blocks.at(-1));};
}
function shrinkFit(fit){let best={l:1,e:Infinity};for(let l=0;l<=1.0001;l+=0.05){const e=fit.reduce((s,x)=>s+(0.5+l*(x.p-0.5)-x.y)**2,0);if(e<best.e)best={l,e};}return p=>0.5+best.l*(p-0.5);}
function groupPlatt(fit,keyOf,{parent=null,k=100,min=30}={}){
 const by=new Map();for(const x of fit)(by.get(keyOf(x))??by.set(keyOf(x),[]).get(keyOf(x))).push(x);
 const glob=plattFit(fit),fns=new Map();
 for(const [g,rs] of by)if(rs.length>=min){const f=plattFit(rs),w=rs.length/(rs.length+k);fns.set(g,{f,w});}
 return x=>{const base=parent?parent(x):glob(x.p),h=fns.get(keyOf(x));return h?h.w*h.f(x.p)+(1-h.w)*base:base;};
}
const METHODS={
 raw:()=>x=>x.p,
 shrinkage:fit=>{const f=shrinkFit(fit);return x=>f(x.p);},
 platt:fit=>{const f=plattFit(fit);return x=>f(x.p);},
 beta:fit=>{const f=betaFit(fit);return x=>f(x.p);},
 isotonic:fit=>{const f=isotonicFit(fit);return x=>f(x.p);},
 plattBySport:fit=>groupPlatt(fit,x=>x.sport),
 plattBySportMarket:fit=>{const sport=groupPlatt(fit,x=>x.sport);return groupPlatt(fit,x=>x.sport+"|"+x.market,{parent:sport});},
 plattByDirection:fit=>groupPlatt(fit,x=>x.p>=0.5?"higher":"lower",{k:0,min:30}),
};
function compare(rows,{minFit=150}={}){
 const slates=[...new Set(rows.map(r=>r.slate))].sort(),scored={};for(const m of Object.keys(METHODS))scored[m]=[];const tested=[];
 for(const s of slates){const fit=rows.filter(r=>r.slate<s),test=rows.filter(r=>r.slate===s);if(fit.length<minFit||!test.length)continue;tested.push(s);
  for(const [m,make] of Object.entries(METHODS)){const f=make(fit);for(const x of test)scored[m].push({...x,q:f(x)});}}
 const out={testSlates:tested,methods:{}};
 for(const [m,rs] of Object.entries(scored)){if(!rs.length)continue;const bySport={};
  for(const sp of [...new Set(rs.map(x=>x.sport))].sort()){const z=rs.filter(x=>x.sport===sp);bySport[sp]={n:z.length,brier:Math.round(brier(z)*1e5)/1e5};}
  out.methods[m]={n:rs.length,brier:Math.round(brier(rs)*1e5)/1e5,logLoss:Math.round(logLoss(rs)*1e5)/1e5,decomposition:decompose(rs),bySport};}
 out.coinFlip=tested.length?0.25:null;
 return out;
}
function breakdown(rows){
 const cells=new Map();
 for(const x of rows){const side=x.p>=0.5?"higher":"lower",ps=side==="higher"?x.p:1-x.p,hit=(side==="higher")===(x.y===1);
  for(const k of [x.sport,x.sport+"|"+x.platform,x.sport+"|"+x.market,x.sport+"|"+x.market+"|"+side]){const c=cells.get(k)??cells.set(k,{n:0,hits:0,sp:0,sq:0}).get(k);c.n++;c.hits+=hit;c.sp+=ps;c.sq+=(x.p-x.y)**2;}}
 const r4=v=>Math.round(v*1e4)/1e4;
 return Object.fromEntries([...cells].sort().map(([k,c])=>[k,{n:c.n,hitRate:r4(c.hits/c.n),meanSelectedProbability:r4(c.sp/c.n),brier:r4(c.sq/c.n)}]));
}
function report(grades,{generatedAt}={}){
 const rows=rowsOf(grades),withQ=rows.map(x=>({...x,q:x.p}));
 const bySport={};for(const sp of [...new Set(rows.map(x=>x.sport))].sort())bySport[sp]=decompose(withQ.filter(x=>x.sport===sp));
 return {kind:"public_standard_calibration_research_v1",generatedAt,researchOnly:true,modelApproved:false,paidRequests:0,tier:"standard",uniqueDecidedForecasts:rows.length,
  slates:[...new Set(rows.map(x=>x.slate))].sort(),
  note:"Research diagnostics on graded Standard forecasts. Calibration methods are fitted on earlier slates and scored on later slates; none changes a frozen forecast or qualifies a model.",
  decomposition:{all:decompose(withQ),bySport},breakdown:breakdown(rows),calibration:compare(rows)};
}
function validatePublic(x){if(x?.kind!=="public_standard_calibration_research_v1"||x.modelApproved!==false||x.paidRequests!==0||/"(playerId|eventId|offerId|player|team)"/.test(JSON.stringify(x)))throw Error("standard_calibration_contract");return true;}
module.exports={rowsOf,decompose,compare,breakdown,report,validatePublic,METHODS};
