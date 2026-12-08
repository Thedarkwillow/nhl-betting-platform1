"use strict";
// CHALLENGER v2 of the full-context predictive distribution. Developed separately from the frozen revision
// (src/full-context-distribution.cjs, frozen as bfc753a139e7ba6e), evaluated on its own prospective reserve.
// Changes from v1: (1) NBA and NHL home/away from the venueV2 schedule fact (NBA official box-row home flag, URL order as
// a validated fallback; NHL official event homeAway), used identically in training and forecasts;
// (2) defense versus position (NHL explicit position groups; neutral when unknown). A head-to-head term was
// removed on 2026-12-08 after the development split (already inspected, run 48137027961) showed it hurt Brier by
// 0.00033; the h2h value is still computed for diagnostics but is not a model feature. Everything else is v1 unchanged.
// Full-context predictive distribution, learned from historical player-games.
// For each sport and market: expected value = ridge regression over context features expressed in the stat's own
// units (recent windows, season and long-run means, opponent allowance, workload rate x load, team share x volume,
// rest and home/away effects); dispersion = negative-binomial alpha fitted on training residuals. P(Higher) at the
// exact offered line comes from that distribution, with pushes excluded. Training rows only use games that started
// before the target game and before the training cut; holdout forecasts use only finals available before their freeze.
const {canonicalTeam}=require("./team-identity-registry.cjs");
const dt=Date.parse,finite=Number.isFinite,DAY=86400000;
const FEATURES=["m3","m5","m10","m20","season","long","opponent","workload","workloadMissing","share","shareMissing","restB2B","restShort","restLong","venue","dvp"];
const GROUPS={recentForm:["m3","m5","m10"],longRun:["m20","long"],opponentDefense:["opponent"],workload:["workload","workloadMissing"],workloadShare:["share","shareMissing"],rest:["restB2B","restShort","restLong"],homeAway:["venue"],defenseVsPosition:["dvp"]};
const MIN_PRIOR=5,MIN_MARKET_TRAIN=400,MAX_MARKET_TRAIN=30000;

// Venue from the event id when the forecast lacks it: NFL ids are season_week_AWAY_HOME.
function venueOf(r){
 const m=/^\d{4}_\d{2}_([A-Z]{2,3})_([A-Z]{2,3})$/.exec(String(r?.eventId??""));if(!m||r.sport!=="NFL")return null;
 const t=canonicalTeam("NFL",r.team),a=canonicalTeam("NFL",m[1]),h=canonicalTeam("NFL",m[2]);
 return t&&t===h?"home":t&&t===a?"away":null;
}
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
const decayMean=a=>{let w=0,m=0;for(let i=0;i<a.length;i++){const k=2**(-i/8);w+=k;m+=k*a[i];}return w?m/w:null;};
function restCat(sport,days){if(!finite(days))return null;if(sport==="NFL")return days<6?"short":days>9?"long":"normal";return days<=1.5?"b2b":days>=4?"long":"normal";}

// Features from prior games (newest first) and context. `prior` are this player's prior games in this market.
function features(sport,prior,{opponentFactor=1,teamShare=null,restDays=null,venue=null,opponentCode=null,dvpFactor=null}){
 if(prior.length<MIN_PRIOR)return null;
 const v=prior.map(x=>x.value),season=decayMean(v.slice(0,20)),long=mean(v);
 const wk=prior.filter(x=>x.workload&&finite(x.workload.value)&&x.workload.value>0).slice(0,20);
 let workload=null;
 if(wk.length>=5){const rate=decayMean(wk.map(x=>x.value/x.workload.value)),load=mean(wk.slice(0,5).map(x=>x.workload.value));workload=rate*load;}
 const rc=restCat(sport,restDays);
 return {m3:mean(v.slice(0,3)),m5:mean(v.slice(0,5)),m10:mean(v.slice(0,10)),m20:mean(v.slice(0,20)),season,long,
  opponent:season*(opponentFactor-1),
  workload:workload===null?0:workload-season,workloadMissing:workload===null?season:0,
  share:teamShare===null?0:teamShare-season,shareMissing:teamShare===null?season:0,
  restB2B:rc==="b2b"?season:0,restShort:rc==="short"?season:0,restLong:rc==="long"?season:0,
  // Signed venue term: +season at home, -season away, 0 when unknown, so a missing venue never removes the mean.
  venue:venue==="home"?season:venue==="away"?-season:0,
  // Head-to-head: prior games against this opponent, shrunk toward the season mean with 3 pseudo-games; 0 when none.
  // Defense versus position: the opponent's allowance to this player's explicit position group (neutral when unknown).
  dvp:finite(dvpFactor)?season*(dvpFactor-1):0,
  h2h:(()=>{const o=canonicalTeam(sport,opponentCode);if(!o)return 0;const h=prior.filter(x=>canonicalTeam(sport,x.opponent)===o).slice(0,10).map(x=>x.value);
   return h.length?h.length/(h.length+3)*(mean(h)-season):0;})()};
}

// Ridge least squares (intercept unpenalized) on selected features.
function ridge(X,y,lambda){
 const d=X[0].length,A=Array.from({length:d},()=>new Array(d).fill(0)),b=new Array(d).fill(0);
 for(let i=0;i<X.length;i++){const x=X[i];for(let j=0;j<d;j++){if(!x[j])continue;b[j]+=x[j]*y[i];for(let k=j;k<d;k++)if(x[k])A[j][k]+=x[j]*x[k];}}
 for(let j=0;j<d;j++){for(let k=0;k<j;k++)A[j][k]=A[k][j];if(j)A[j][j]+=lambda*X.length;else A[0][0]+=1e-9;}
 return solve(A,b);
}
function solve(A,b){
 const n=b.length,M=A.map((r,i)=>[...r,b[i]]);
 for(let c=0;c<n;c++){let p=c;for(let r=c+1;r<n;r++)if(Math.abs(M[r][c])>Math.abs(M[p][c]))p=r;
  if(Math.abs(M[p][c])<1e-12)return null;[M[c],M[p]]=[M[p],M[c]];
  for(let r=0;r<n;r++){if(r===c)continue;const f=M[r][c]/M[c][c];if(!f)continue;for(let k=c;k<=n;k++)M[r][k]-=f*M[c][k];}}
 return M.map((r,i)=>r[n]/r[i]);
}
const vec=(f,names)=>[1,...names.map(k=>f[k])];
// Without an intercept the first column is 0, so the ridge leaves its weight at 0 and predictions scale with the player.
const vecI=(f,names,intercept)=>[intercept?1:0,...names.map(k=>f[k])];

// Retrospective training rows: for every historical player-game before the cut, features from games that started earlier.
function trainingRows(finals,{cutMs,markets}){
 const want=new Set(markets),byPM=new Map(),byM=new Map(),team=new Map();
 for(const v of finals){if(v.officialFinal!==true||!Number.isSafeInteger(v.value))continue;const mk=v.sport+"|"+v.market;if(!want.has(mk))continue;
  const k=mk+"|"+v.playerId;(byPM.get(k)??byPM.set(k,[]).get(k)).push(v);(byM.get(mk)??byM.set(mk,[]).get(mk)).push(v);}
 // Team opportunity totals per event, per sport and unit, for workload share.
 const tKey=(sport,unit,tm)=>sport+"|"+unit+"|"+tm;
 for(const arr of byM.values())for(const v of arr){const tm=canonicalTeam(v.sport,v.team),w=v.workload;if(!tm||!w||!finite(w.value)||w.value<0)continue;
  const k=tKey(v.sport,w.unit,tm),m=team.get(k)??team.set(k,new Map()).get(k);const g=m.get(v.eventId)??{startAt:v.startAt,availableAt:v.availableAt,total:0,players:new Set()};if(dt(v.availableAt)>dt(g.availableAt))g.availableAt=v.availableAt;
  if(!g.players.has(v.playerId)){g.players.add(v.playerId);g.total+=w.value;}m.set(v.eventId,g);}
 const teamSeries=new Map([...team].map(([k,m])=>[k,[...m.values()].sort((a,b)=>dt(a.startAt)-dt(b.startAt))]));
 // Opponent allowance at each game start: sliding 120-day window per market, shrunk with 40 pseudo-rows.
 const oppAt=new Map();
 for(const [mk,arr] of byM){
  const s=[...arr].sort((a,b)=>dt(a.startAt)-dt(b.startAt));let lo=0,hi=0,S=0,N=0;const per=new Map();
  for(const v of s){const t=dt(v.startAt);
   while(hi<s.length&&dt(s[hi].startAt)<t){const x=s[hi++];S+=x.value;N++;const o=canonicalTeam(x.sport,x.opponent);if(o){const p=per.get(o)??[0,0];p[0]+=x.value;p[1]++;per.set(o,p);}}
   while(lo<hi&&dt(s[lo].startAt)<t-120*DAY){const x=s[lo++];S-=x.value;N--;const o=canonicalTeam(x.sport,x.opponent);if(o){const p=per.get(o);p[0]-=x.value;p[1]--;}}
   const o=canonicalTeam(v.sport,v.opponent),p=o?per.get(o):null;
   oppAt.set(v,N>=50&&S>0&&p&&p[1]>0?Math.min(1.5,Math.max(0.67,(p[0]+40*S/N)/((p[1]+40)*S/N))):1);
  }
 }
 const posAt=positionAllowance([...byM.values()].flat(),v=>dt(v.startAt));
 const rows=new Map();
 for(const [k,arr] of byPM){
  const mk=k.split("|").slice(0,2).join("|"),s=[...arr].sort((a,b)=>dt(b.startAt)-dt(a.startAt));
  for(let i=0;i<s.length;i++){const v=s[i];if(!(dt(v.startAt)<cutMs))continue;
   const prior=[],seen=new Set([v.eventId]);for(let j=i+1;j<s.length&&prior.length<82;j++){if(seen.has(s[j].eventId)||!(dt(s[j].startAt)<dt(v.startAt)))continue;seen.add(s[j].eventId);prior.push(s[j]);}
   const share=teamShareAt(v,prior,teamSeries,tKey);
   const f=features(v.sport,prior,{opponentFactor:oppAt.get(v)??1,teamShare:share,restDays:prior[0]?(dt(v.startAt)-dt(prior[0].startAt))/DAY:null,venue:v.venue??v.venueV2??null,opponentCode:v.opponent??null,
    dvpFactor:posAt(v.sport,v.market,v.positionV2??null,v.opponent,dt(v.startAt))});
   if(f)(rows.get(mk)??rows.set(mk,[]).get(mk)).push({f,y:v.value,t:dt(v.startAt)});
  }
 }
 return {rows,teamSeries,tKey};
}
function teamShareAt(v,prior,teamSeries,tKey,asOfMs=null){
 const tm=canonicalTeam(v.sport,v.team),g=prior.filter(x=>x.workload&&finite(x.workload.value)&&x.workload.value>=0&&canonicalTeam(x.sport,x.team)===tm).slice(0,10);
 if(!tm||g.length<5)return null;
 const series=teamSeries.get(tKey(v.sport,g[0].workload.unit,tm));if(!series)return null;
 const t=dt(v.startAt),byStart=new Map(series.map(x=>[x.startAt,x.total]));
 const shares=[],vals=[],opp=[];for(const x of g){const tot=byStart.get(x.startAt);if(!(tot>0))continue;shares.push(x.workload.value/tot);opp.push(x.workload.value);vals.push(x.value);}
 if(shares.length<5)return null;
 const before=series.filter(x=>dt(x.startAt)<t&&(asOfMs===null||dt(x.availableAt)<=asOfMs)).slice(-8).map(x=>x.total);if(before.length<3)return null;
 const o=opp.reduce((a,b)=>a+b,0);if(!(o>0))return null;
 return decayMean(shares)*mean(before)*(vals.reduce((a,b)=>a+b,0)/o);
}

// Fit per market: ridge penalty chosen on the last 20% of training time; dispersion from residuals.
function fitMarket(rows,names=FEATURES){
 const s=[...rows].sort((a,b)=>a.t-b.t).slice(-MAX_MARKET_TRAIN);if(s.length<MIN_MARKET_TRAIN)return null;
 const cut=Math.floor(s.length*0.8),a=s.slice(0,cut),b=s.slice(cut);
 // Intercept or proportional (no intercept) form, and the penalty, are chosen on the validation slice.
 let best=null;
 for(const intercept of [true,false])for(const l of [1e-4,1e-3,1e-2,0.1]){const X=a.map(r=>vecI(r.f,names,intercept));const w=ridge(X,a.map(r=>r.y),l);if(!w)continue;
  const e=b.reduce((t,r)=>t+(Math.max(0.05,dot(w,vecI(r.f,names,intercept)))-r.y)**2,0)/b.length;if(!best||e<best.mse)best={lambda:l,mse:e,intercept};}
 if(!best)return null;
 const w=ridge(s.map(r=>vecI(r.f,names,best.intercept)),s.map(r=>r.y),best.lambda);if(!w)return null;
 let num=0,den=0;for(const r of s){const mu=Math.max(0.05,dot(w,vecI(r.f,names,best.intercept)));num+=(r.y-mu)**2-mu;den+=mu*mu;}
 return {names,w,intercept:best.intercept,lambda:best.lambda,alpha:Math.max(0,num/den),trainRows:s.length,validationMse:best.mse};
}
const dot=(w,x)=>w.reduce((s,wi,i)=>s+wi*x[i],0);
function predictMean(m,f){return Math.max(0.05,dot(m.w,vecI(f,m.names,m.intercept!==false)));}

// Features for a prospective forecast row, using only finals available before its freeze clock.
// Opponent allowance to a position group in a 120-day window before t, shrunk with 40 pseudo-rows to the group's
// mean over the same window; uses only rows that started (training) or were available (forecasts) before t.
function positionAllowance(rows,clockOf){
 const by=new Map();
 for(const v of rows){const g=v.positionV2;if(g!=="F"&&g!=="G")continue;const o=canonicalTeam(v.sport,v.opponent);if(!o)continue;
  const k=v.sport+"|"+v.market+"|"+g;const x=by.get(k)??by.set(k,{all:[],opp:new Map()}).get(k);const t=clockOf(v);if(!finite(t))continue;
  x.all.push([t,v.value]);(x.opp.get(o)??x.opp.set(o,[]).get(o)).push([t,v.value]);}
 const prep=a=>{a.sort((p,q)=>p[0]-q[0]);const ps=[0];for(const [,v] of a)ps.push(ps[ps.length-1]+v);return {t:a.map(x=>x[0]),ps};};
 const idx=new Map([...by].map(([k,x])=>[k,{all:prep(x.all),opp:new Map([...x.opp].map(([o,a])=>[o,prep(a)]))}]));
 const lb=(arr,t)=>{let lo=0,hi=arr.length;while(lo<hi){const m=(lo+hi)>>1;if(arr[m]<t)lo=m+1;else hi=m;}return lo;};
 const win=(p,t)=>{const i=lb(p.t,t-120*DAY),j=lb(p.t,t);return [p.ps[j]-p.ps[i],j-i];};
 return (sport,market,group,opp,t)=>{
  if(group!=="F"&&group!=="G")return null;const x=idx.get(sport+"|"+market+"|"+group),o=canonicalTeam(sport,opp);if(!x||!o)return null;
  const [S,N]=win(x.all,t);const p=x.opp.get(o);if(N<50||!(S>0)||!p)return null;const [s,n]=win(p,t);if(!n)return null;
  return Math.min(1.5,Math.max(0.67,(s+40*S/N)/((n+40)*S/N)));
 };
}
// Schedule fact: the home/away role of a team in an event, from archived official sources (see venueV2).
function scheduleVenue(idx,r){
 if(!idx.venueBySchedule){idx.venueBySchedule=new Map();for(const arr of idx.byPlayer.values())for(const v of arr){const t=canonicalTeam(v.sport,v.team);
  if(t&&(v.venueV2==="home"||v.venueV2==="away"))idx.venueBySchedule.set(v.sport+"|"+v.eventId+"|"+t,v.venueV2);}}
 return idx.venueBySchedule.get(r.sport+"|"+r.eventId+"|"+canonicalTeam(r.sport,r.team))??null;
}
function forecastPositionAllowance(idx){
 if(!idx.positionAllowanceV2){const all=[];for(const arr of idx.byPlayer.values())all.push(...arr);idx.positionAllowanceV2=positionAllowance(all,v=>dt(v.availableAt));}
 return idx.positionAllowanceV2;
}
function forecastFeatures(r,idx,{opponentFactor,teamSeries,tKey}){
 const t=dt(r.asOf),all=idx.byPlayer.get(JSON.stringify([r.sport,r.market,r.playerId]))??[],seen=new Set([r.eventId]),prior=[];
 for(const v of all){if(seen.has(v.eventId)||!(dt(v.availableAt)<=t)||!(dt(v.startAt)<t))continue;seen.add(v.eventId);prior.push(v);if(prior.length>=82)break;}
 const share=teamShareAt({...r,startAt:r.startAt},prior,teamSeries,tKey,t);
 return features(r.sport,prior,{opponentFactor,teamShare:share,restDays:prior[0]?(dt(r.startAt)-dt(prior[0].startAt))/DAY:null,venue:r.venue??venueOf(r)??scheduleVenue(idx,r),opponentCode:r.opponent??null,
  dvpFactor:forecastPositionAllowance(idx)(r.sport,r.market,prior.find(x=>x.positionV2)?.positionV2??null,r.opponent,t)});
}
// Fit on history before the cut and score holdout forecasts. `rows` carry r.g (the original grade) and r.c.
// Fit models on history before cutMs and score the given forecast rows; returns per-row probabilities.
function fitAndScore(targets,finals,idx,{cutMs,sides,opponentFactor,markets,names=FEATURES}){
 const {rows:tr,teamSeries,tKey}=trainingRows(finals,{cutMs,markets});const models=new Map();
 for(const mk of markets){const m=fitMarket(tr.get(mk)??[],names);if(m)models.set(mk,m);}
 const out=[];
 for(const r of targets){const m=models.get(r.sport+"|"+r.market);if(!m)continue;
  const f=forecastFeatures(r.g,idx,{opponentFactor:opponentFactor(idx,r.g).factor,teamSeries,tKey});if(!f)continue;
  const mu=predictMean(m,f),p=sides(mu,mu+m.alpha*mu*mu,r.g.line);if(finite(p))out.push({r,p,mu,alpha:m.alpha,actual:actualOf(idx,r.g)});}
 return out;
}
// The final value for the forecast's own event, when archived (used only for diagnostics and continuous fits).
function actualOf(idx,g){const a=idx.byPlayer.get(JSON.stringify([g.sport,g.market,g.playerId]))??[];const v=a.find(x=>x.eventId===g.eventId);return v?v.value:null;}
// Line anchoring and variance inflation, fitted on continuous outcomes of calibration rows:
// mean' = line + k (mean - line), variance' = v * (mean' + alpha mean'^2).
function fitAnchoring(rows){
 const ok=rows.filter(x=>finite(x.actual)&&finite(x.mu)&&finite(x.r.g.line));if(ok.length<100)return null;
 let best={k:1,sse:Infinity};
 for(let k=0;k<=1.0001;k+=0.05){let e=0;for(const x of ok){const m=x.r.g.line+k*(x.mu-x.r.g.line);e+=(x.actual-m)**2;}if(e<best.sse-1e-9)best={k:Math.round(k*100)/100,sse:e};}
 let num=0;for(const x of ok){const m=Math.max(0.05,x.r.g.line+best.k*(x.mu-x.r.g.line));num+=(x.actual-m)**2/(m+x.alpha*m*m);}
 return {k:best.k,v:Math.min(6,Math.max(0.5,num/ok.length)),rows:ok.length};
}
// Calibration map p -> sigmoid(a + b*logit(p)), grid-fitted by Brier on calibration rows only.
function fitCalibration(pairs){
 const lg=p=>Math.log(Math.min(0.99,Math.max(0.01,p))/(1-Math.min(0.99,Math.max(0.01,p)))),sg=x=>1/(1+Math.exp(-x));
 let best={a:0,b:1,brier:Infinity};
 for(let b=0;b<=1.5001;b+=0.05)for(let a=-0.5;a<=0.5001;a+=0.05){let e=0;for(const {p,y} of pairs)e+=(sg(a+b*lg(p))-y)**2;e/=pairs.length;if(e<best.brier-1e-12)best={a:Math.round(a*100)/100,b:Math.round(b*100)/100,brier:e};}
 return {...best,apply:p=>sg(best.a+best.b*lg(p)),rows:pairs.length};
}
function applyDistribution(rows,holdout,finals,idx,{cutMs,sides,opponentFactor,calibrationRows=[],calibrationCutMs=NaN}){
 const out={method:{training:"every historical player-game in the forecast markets that started before the holdout cut; features use only games that started earlier",
  expectedValue:"ridge regression per sport and market over "+FEATURES.join(", ")+" (penalty chosen on the last 20% of training time)",
  distribution:"negative binomial with alpha fitted on training residuals; P(Higher) at the exact line, pushes excluded",
  scoring:"holdout forecasts only, with finals available before each freeze clock",ablation:"refit without each feature group; holdout Brier change (positive means the group helped)"},markets:{},ablation:{}};
 if(!finite(cutMs)||!holdout.length)return out;
 const markets=[...new Set(holdout.map(r=>r.sport+"|"+r.market))];
 const {rows:tr,teamSeries,tKey}=trainingRows(finals,{cutMs,markets});
 const models=new Map();
 for(const mk of markets){const m=fitMarket(tr.get(mk)??[]);out.markets[mk]=m?{trainRows:m.trainRows,lambda:m.lambda,alpha:Math.round(m.alpha*1e4)/1e4,coefficients:Object.fromEntries(["intercept",...m.names].map((k,i)=>[k,Math.round(m.w[i]*1e4)/1e4]))}:{status:"insufficient_training_rows",trainRows:(tr.get(mk)??[]).length};if(m)models.set(mk,m);}
 // Features for every holdout forecast first, to check that each feature is populated at prediction time as it was in training.
 const cand=[];
 for(const r of holdout){if(!models.has(r.sport+"|"+r.market))continue;
  const f=forecastFeatures(r.g,idx,{opponentFactor:opponentFactor(idx,r.g).factor,teamSeries,tKey});if(f)cand.push({r,f});}
 const nz=(arr,k)=>arr.length?arr.filter(x=>x.f[k]!==0&&finite(x.f[k])).length/arr.length:0;
 const allTrain=[...tr.values()].flat(),mismatch=FEATURES.filter(k=>nz(allTrain,k)>=0.5&&nz(cand,k)<=0.1);
 out.featureCoverage=Object.fromEntries(FEATURES.map(k=>[k,{training:Math.round(nz(allTrain,k)*1000)/1000,holdout:Math.round(nz(cand,k)*1000)/1000}]));
 out.neutralizedForCoverageMismatch=mismatch;
 let active=FEATURES;
 if(mismatch.length){active=FEATURES.filter(k=>!mismatch.includes(k));models.clear();for(const mk of markets){const m=fitMarket(tr.get(mk)??[],active);if(m)models.set(mk,m);}}
 const scored=[];
 for(const {r,f} of cand){const m=models.get(r.sport+"|"+r.market);if(!m)continue;
  const mu=predictMean(m,f),p=sides(mu,mu+m.alpha*mu*mu,r.g.line);if(!finite(p))continue;
  r.c.fullContextV2=p;scored.push({r,f,mu,alpha:m.alpha,actual:actualOf(idx,r.g)});}
 // Overconfidence diagnostics on holdout outcomes (reported only; nothing is fitted on them).
 {const ok=scored.filter(x=>finite(x.actual));
  if(ok.length){const vr=ok.reduce((t,x)=>t+(x.actual-x.mu)**2/(x.mu+x.alpha*x.mu*x.mu),0)/ok.length;
   const gapModel=ok.reduce((t,x)=>t+Math.abs(x.mu-x.r.g.line),0)/ok.length,gapActual=ok.reduce((t,x)=>t+Math.abs(x.actual-x.r.g.line),0)/ok.length;
   const lineCloser=ok.filter(x=>Math.abs(x.actual-x.r.g.line)<Math.abs(x.actual-x.mu)).length/ok.length;
   out.diagnostics={rows:ok.length,varianceRatio:Math.round(vr*1000)/1000,meanAbsModelToLine:Math.round(gapModel*1000)/1000,meanAbsActualToLine:Math.round(gapActual*1000)/1000,lineCloserToActualShare:Math.round(lineCloser*1000)/1000,
    note:"varianceRatio above 1 means outcomes vary more than the model's distribution; lineCloserToActualShare above 0.5 means the offered line predicts the outcome better than the model mean"};}}
 // Leakage-free calibration: a second model trained before the first forecast day scores the training-period
 // forecasts; the fitted map is applied to holdout probabilities. Raw probabilities are kept alongside.
 out.calibration={status:"not_fitted"};
 // Calibration needs at least 300 forecasts over 3 Pacific days; a slope below 0.2 means the calibration sample found
 // no usable signal and would collapse the model to a constant, so it is reported and not applied.
 // Line-anchored challenger: k and v fitted on continuous outcomes of training-period forecasts scored by a model
 // trained before the first forecast day. Reported separately; it is not the probability calibration below.
 out.anchoring={status:"not_fitted"};
 if(finite(calibrationCutMs)&&calibrationRows.length){
  const calScored=fitAndScore(calibrationRows,finals,idx,{cutMs:calibrationCutMs,sides,opponentFactor,markets:[...new Set(calibrationRows.map(r=>r.sport+"|"+r.market))],names:active});
  const an=fitAnchoring(calScored);
  if(!an)out.anchoring={status:"insufficient_rows_with_outcomes",rows:calScored.filter(x=>finite(x.actual)).length,needs:100};
  else{out.anchoring={status:"fitted",rows:an.rows,k:an.k,varianceInflation:Math.round(an.v*1000)/1000};
   for(const x of scored){const m=Math.max(0.05,x.r.g.line+an.k*(x.mu-x.r.g.line)),p=sides(m,an.v*(m+x.alpha*m*m),x.r.g.line);if(finite(p))x.r.c.fullContextV2Anchored=p;}}
 }
 const calSlates=new Set(calibrationRows.map(r=>r.slate)).size;
 for(const x of scored)x.r.c.fullContextV2Raw=x.r.c.fullContextV2;
 if(!finite(calibrationCutMs)||calibrationRows.length<300||calSlates<3)out.calibration={status:"insufficient_calibration_rows",rows:calibrationRows.length,slates:calSlates,needs:"300 rows over 3 days"};
 else{
  const pairs=fitAndScore(calibrationRows,finals,idx,{cutMs:calibrationCutMs,sides,opponentFactor,markets:[...new Set(calibrationRows.map(r=>r.sport+"|"+r.market))],names:active}).map(x=>({p:x.p,y:x.r.y}));
  const cal=pairs.length>=300?fitCalibration(pairs):null;
  if(!cal)out.calibration={status:"insufficient_calibration_rows",rows:pairs.length,slates:calSlates};
  else if(cal.b<0.2)out.calibration={status:"no_signal_in_calibration_sample",rows:cal.rows,a:cal.a,b:cal.b};
  else{out.calibration={status:"fitted",rows:cal.rows,slates:calSlates,a:cal.a,b:cal.b,calibrationBrier:Math.round(cal.brier*1e4)/1e4,trainedBefore:new Date(calibrationCutMs).toISOString()};
   for(const x of scored)x.r.c.fullContextV2=cal.apply(x.r.c.fullContextV2Raw);
   out.calibrationApply=cal.apply;}
 }
 out.scoredHoldout=scored.length;
 const base=scored.length?scored.reduce((s,x)=>s+(x.r.c.fullContextV2-x.r.y)**2,0)/scored.length:null;
 out.holdoutBrier=base;
 for(const [g,drop] of Object.entries(GROUPS)){
  const names=active.filter(k=>!drop.includes(k)),ms=new Map();if(names.length===active.length){out.ablation[g]=null;continue;}for(const mk of markets){const m=fitMarket(tr.get(mk)??[],names);if(m)ms.set(mk,m);}
  let e=0,n=0;for(const {r,f} of scored){const m=ms.get(r.sport+"|"+r.market);if(!m)continue;const mu=predictMean(m,f);let p=sides(mu,mu+m.alpha*mu*mu,r.g.line);if(!finite(p))continue;if(out.calibrationApply)p=out.calibrationApply(p);e+=(p-r.y)**2-(r.c.fullContextV2-r.y)**2;n++;}
  out.ablation[g]=n?{rows:n,helpsBy:Math.round(e/n*1e5)/1e5}:null;
 }
 out.trainingRows=Object.fromEntries([...tr].map(([k,v])=>[k,v.length]));
 delete out.calibrationApply;
 return out;
}
module.exports={scheduleVenue,REVISION_LABEL:"full-context-v2",fitAnchoring,actualOf,fitCalibration,fitAndScore,venueOf,applyDistribution,FEATURES,GROUPS,features,ridge,trainingRows,fitMarket,predictMean,forecastFeatures,teamShareAt,MIN_MARKET_TRAIN};
