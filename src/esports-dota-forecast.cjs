"use strict";
// Dota 2 per-series forecasts for exact listed maps: kills and Underdog fantasy points (official formula,
// src/esports-fantasy-scoring.cjs). Uses only maps that STARTED before the forecast clock.
//  - per-map level: exponentially weighted player mean (half-life 10 maps) shrunk to the league with 4 pseudo-maps;
//  - per-map spread: league dispersion of residuals (kills: negative-binomial alpha; fantasy: residual variance
//    proportional to the mean), estimated from history only;
//  - dependence between maps of one series: correlation of the same player's residuals across maps of the same
//    OpenDota series, estimated from history (falls back to 0 with fewer than 50 pairs, and is reported);
//  - listed-maps total: mean k*mu, variance k*v + k(k-1)*rho*v; kills via a negative binomial with that mean and
//    variance, fantasy via a normal (scores move in 0.02 steps).
// Fantasy uses joint per-map scores (3K + 2A - D + 0.02LH computed on the same map), never independent components.
const {mapScore}=require("./esports-fantasy-scoring.cjs");
const dt=Date.parse,HALF=10,PRIOR=4,MIN_PRIOR=5;
const lgamma=z=>{const g=[0.99999999999980993,676.5203681218851,-1259.1392167224028,771.32342877765313,-176.61502916214059,12.507343278686905,-0.13857109526572012,9.9843695780195716e-6,1.5056327351493116e-7];
 if(z<0.5)return Math.log(Math.PI/Math.sin(Math.PI*z))-lgamma(1-z);z-=1;let x=g[0];for(let i=1;i<9;i++)x+=g[i]/(z+i);const t=z+7.5;return 0.5*Math.log(2*Math.PI)+(z+0.5)*Math.log(t)-t+Math.log(x);};
const erf=x=>{const s=Math.sign(x);x=Math.abs(x);const t=1/(1+0.3275911*x);return s*(1-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-0.284496736)*t+0.254829592)*t*Math.exp(-x*x));};
const Phi=z=>0.5*(1+erf(z/Math.SQRT2));
// Per-player per-map rows from archived OpenDota documents, with the map's order inside its series.
function mapRows(docs,beforeMs=Infinity){
 const ok=docs.filter(d=>d?.kind==="opendota_pro_match_v1"&&dt(d.startTime)<beforeMs);
 const bySeries=new Map();for(const d of ok)if(Number.isSafeInteger(d.seriesId))(bySeries.get(d.seriesId)??bySeries.set(d.seriesId,[]).get(d.seriesId)).push(d);
 const order=new Map();for(const s of bySeries.values()){s.sort((a,b)=>dt(a.startTime)-dt(b.startTime));s.forEach((d,i)=>order.set(d.matchId,i+1));}
 const out=[];
 for(const d of ok)for(const p of d.players??[])if(Number.isSafeInteger(p.accountId)&&Number.isSafeInteger(p.kills))
  out.push({player:p.accountId,matchId:d.matchId,seriesId:d.seriesId??null,mapNo:order.get(d.matchId)??null,t:dt(d.startTime),kills:p.kills,fantasy:mapScore(p),team:p.teamId,opp:p.opponentTeamId});
 return out.sort((a,b)=>a.t-b.t||a.matchId-b.matchId);
}
// History statistics needed by the forecast, all from rows before the clock.
function fit(rows,stat){
 const vals=rows.filter(r=>Number.isFinite(r[stat]));if(vals.length<200)return null;
 const L=vals.reduce((s,r)=>s+r[stat],0)/vals.length;
 const by=new Map();for(const r of vals)(by.get(r.player)??by.set(r.player,[]).get(r.player)).push(r);
 // Residuals against each player's prior-only level (rolling), for dispersion and within-series correlation.
 const res=[];for(const list of by.values()){let num=0,den=0;for(const r of list){if(den>=MIN_PRIOR){const mu=Math.max(0.05,(num+PRIOR*L)/(den+PRIOR));res.push({r,mu,e:r[stat]-mu});}
   const w=2**(-1/HALF);num=num*w+r[stat];den=den*w+1;}}
 if(res.length<100)return null;
 let a=0,b=0;for(const x of res){a+=x.e*x.e-(stat==="kills"?x.mu:0);b+=x.mu*x.mu;}
 const disp=stat==="kills"?Math.max(0.01,a/b):Math.max(1e-3,res.reduce((s,x)=>s+x.e*x.e/x.mu,0)/res.length);// kills: NB alpha; fantasy: var/mean
 const sv=x=>stat==="kills"?x.mu+disp*x.mu*x.mu:disp*x.mu;
 const bySer=new Map();for(const x of res)if(x.r.seriesId!==null){const k=x.r.player+"|"+x.r.seriesId;(bySer.get(k)??bySer.set(k,[]).get(k)).push(x.e/Math.sqrt(sv(x)));}
 let sxy=0,sxx=0,n=0;for(const z of bySer.values())for(let i=0;i<z.length;i++)for(let j=i+1;j<z.length;j++){sxy+=z[i]*z[j];sxx+=(z[i]*z[i]+z[j]*z[j])/2;n++;}
 const rho=n>=50&&sxx>0?Math.max(-0.2,Math.min(0.8,sxy/sxx)):0;
 return {stat,league:L,disp,rho,rhoPairs:n,players:by};
}
function level(F,player,beforeMs){
 const list=(F.players.get(player)??[]).filter(r=>r.t<beforeMs);if(list.length<MIN_PRIOR)return null;
 let num=0,den=0;for(const r of list){const w=2**(-1/HALF);num=num*w+r[F.stat];den=den*w+1;}
 const last=list.slice(-10);return {mu:Math.max(0.05,(num+PRIOR*F.league)/(den+PRIOR)),prior:list.length,simple:last.reduce((s,r)=>s+r[F.stat],0)/last.length};
}
function nbCdf(k,m,v){// P(Y<=k) for a negative binomial with mean m and variance v (Poisson when v<=m)
 if(k<0)return 0;const a=v>m?(v-m)/(m*m):0;let s=0;
 for(let j=0;j<=k;j++)s+=Math.exp(a>1e-9?lgamma(j+1/a)-lgamma(1/a)-lgamma(j+1)+(1/a)*Math.log(1/(1+a*m))+j*Math.log(a*m/(1+a*m)):j*Math.log(m)-m-lgamma(j+1));
 return Math.min(1,s);
}
// Forecast the listed-maps total for one player. Returns null when evidence is insufficient (abstain).
function forecast(F,player,{maps,line,beforeMs,rho=F.rho,useSimple=false}){
 const lv=level(F,player,beforeMs);if(!lv||!Array.isArray(maps)||!maps.length||!Number.isFinite(line))return null;
 const k=maps.length,mu=useSimple?Math.max(0.05,lv.simple):lv.mu,v=F.stat==="kills"?mu+F.disp*mu*mu:F.disp*mu;
 const m=k*mu,V=k*v+k*(k-1)*rho*v;
 let pLower,pPush=0;
 if(F.stat==="kills"){pLower=nbCdf(Math.ceil(line)-1,m,V);if(Number.isInteger(line))pPush=nbCdf(line,m,V)-pLower;}
 else pLower=Phi((line-m)/Math.sqrt(V));
 const pHigher=Math.max(0,1-pLower-pPush);
 return {mean:m,sd:Math.sqrt(V),pHigher,pLower,pPush,priorMaps:lv.prior,rho,stat:F.stat};
}
// Historical-frequency baseline (same rule as the COD/Valorant title models): share of the player's earlier series in
// which the player played every listed map and the listed-maps total went over the line, with a uniform prior;
// pushes excluded. Abstains (null) with fewer than 5 such series. Uses only maps that started before the clock.
function historicalFrequency(F,player,{maps,line,beforeMs}){
 if(!F||!Array.isArray(maps)||!maps.length||!Number.isFinite(line))return null;
 const by=new Map();for(const r of F.players.get(player)??[])if(r.t<beforeMs&&r.seriesId!==null&&maps.includes(r.mapNo))(by.get(r.seriesId)??by.set(r.seriesId,[]).get(r.seriesId)).push(r);
 let n=0,over=0,push=0;for(const rs of by.values()){if(new Set(rs.map(r=>r.mapNo)).size!==maps.length||rs.length!==maps.length)continue;
  const y=Math.round(rs.reduce((s,r)=>s+r[F.stat],0)*100)/100;n++;if(y>line)over++;else if(y===line)push++;}
 if(n<5)return null;const p=(over+1)/(n-push+2);return {pHigher:Math.round(p*1e4)/1e4,pLower:Math.round((1-p)*1e4)/1e4,n};
}
// Chronological backtest on historical series (maps 1+2 totals), proxy line = floor(2 x recent-10 average) + 0.5.
// Compares the model with simple averages and with an independence (rho = 0) variant.
function backtest(docs,stat,{warmShare=0.4}={}){
 const rows=mapRows(docs),series=new Map();
 for(const r of rows)if(r.seriesId!==null&&(r.mapNo===1||r.mapNo===2)&&Number.isFinite(r[stat])){const k=r.player+"|"+r.seriesId;(series.get(k)??series.set(k,[]).get(k)).push(r);}
 const targets=[...series.values()].filter(x=>x.length===2).sort((a,b)=>a[0].t-b[0].t);
 const start=targets[Math.floor(targets.length*warmShare)]?.[0]?.t;if(!start)return {status:"insufficient_series",stat,series:targets.length};
 const F=fit(rows.filter(r=>r.t<start),stat);if(!F)return {status:"insufficient_history",stat};
 const acc={model:[],independent:[],simpleAverage:[]};let mae={model:0,simpleAverage:0},n=0;
 for(const pair of targets){if(pair[0].t<start)continue;const y=pair[0][stat]+pair[1][stat],lv=level(F,pair[0].player,pair[0].t);if(!lv)continue;
  const line=Math.floor(2*lv.simple)+0.5,o=y>line?1:0;
  const a=forecast(F,pair[0].player,{maps:[1,2],line,beforeMs:pair[0].t}),b=forecast(F,pair[0].player,{maps:[1,2],line,beforeMs:pair[0].t,rho:0}),c=forecast(F,pair[0].player,{maps:[1,2],line,beforeMs:pair[0].t,useSimple:true});
  for(const [k,f] of [["model",a],["independent",b],["simpleAverage",c]]){const p=Math.min(0.999,Math.max(0.001,f.pHigher/(f.pHigher+f.pLower)));acc[k].push({brier:(p-o)**2,ll:-(o?Math.log(p):Math.log(1-p))});}
  mae.model+=Math.abs(a.mean-y);mae.simpleAverage+=Math.abs(c.mean-y);n++;}
 const s=arr=>arr.length?{n:arr.length,brier:Math.round(arr.reduce((t,x)=>t+x.brier,0)/arr.length*1e4)/1e4,logLoss:Math.round(arr.reduce((t,x)=>t+x.ll,0)/arr.length*1e4)/1e4}:null;
 return {stat,scope:"maps 1+2 totals",trainCut:new Date(start).toISOString(),rho:Math.round(F.rho*1000)/1000,rhoPairs:F.rhoPairs,dispersion:Math.round(F.disp*1e4)/1e4,
  model:s(acc.model),independentMaps:s(acc.independent),simpleAverage:s(acc.simpleAverage),mae:n?{model:Math.round(mae.model/n*1000)/1000,simpleAverage:Math.round(mae.simpleAverage/n*1000)/1000}:null,
  label:"historical backtest at proxy lines; not offered-line performance"};
}
module.exports={mapRows,fit,level,forecast,historicalFrequency,backtest,nbCdf};
