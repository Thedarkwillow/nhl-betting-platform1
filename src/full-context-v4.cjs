"use strict";
// CHALLENGER v4: challenger v3's architecture (workload x conversion, per-market distributions, exact thresholds,
// line anchoring, calibration) plus contextual evidence. v1, v2 and v3 stay frozen; only pure helpers are imported
// from the frozen v2 file. New NBA context (src/nba-context-v4.cjs, reconciled ESPN games, games before the target
// only): player shot-zone profile against the opponent's zone defense (efficiency and attempt mix), usage trend,
// starter-status shift, and pace. Each enters the direct mean, workload or conversion in the stat's own units and is
// neutral (0) when evidence is missing; training/live coverage is reported by the evaluation. NHL context
// (src/nhl-context-v4.cjs): opponent team save percentage and power-play exposure (player PP share x opponent penalties).
const v2=require("./full-context-v2.cjs");
const {canonicalTeam}=require("./team-identity-registry.cjs");
const dt=Date.parse,finite=Number.isFinite,DAY=86400000;
const DIRECT=[...v2.FEATURES,"h2h3","partRate","missingLoad","zoneEff","zoneFreq","usageTrend","starterShift","paceRatio","goalieAdj","ppExposure","snapTrend"];
const WORK=["wM3","wM5","wM10","wLong","wPart","wMissing","wB2B","wVenue","wStarter","wPace","wSnap"];
const RATE=["rDecay","rLong","rOpp","rDvp","rH2h","rVenue","rZone","rUsage","rPace","rGoalie","rPP"];
const GROUPS={recentForm:["m3","m5","m10"],longRun:["m20","long"],opponentDefense:["opponent","rOpp"],workloadHistory:["workload","workloadMissing"],
 workloadShare:["share","shareMissing"],rest:["restB2B","restShort","restLong","wB2B"],homeAway:["venue","wVenue","rVenue"],defenseVsPosition:["dvp","rDvp"],
 headToHead:["h2h3","rH2h"],availability:["partRate","missingLoad","wPart","wMissing"],
 shotZones:["zoneEff","zoneFreq","rZone"],usageRole:["usageTrend","starterShift","wStarter","rUsage"],pace:["paceRatio","wPace","rPace"],
 opposingGoaltending:["goalieAdj","rGoalie"],specialTeams:["ppExposure","rPP"],snapShare:["snapTrend","wSnap"]};
const FAMILIES=["poisson","negbin","zinb","dnorm"];
const MIN_PRIOR=5,MIN_TRAIN=400,MAX_TRAIN=30000,GH=[[-2.0202,0.0200],[-0.9586,0.3936],[0,0.9453],[0.9586,0.3936],[2.0202,0.0200]].map(([z,w])=>[z*Math.SQRT2,w/Math.sqrt(Math.PI)]);
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
const decayMean=a=>{let w=0,m=0;for(let i=0;i<a.length;i++){const k=2**(-i/8);w+=k;m+=k*a[i];}return w?m/w:null;};
const dot=(w,x)=>w.reduce((s,wi,i)=>s+wi*x[i],0);
// ---------- distributions ----------
const LG=[0.99999999999980993,676.5203681218851,-1259.1392167224028,771.32342877765313,-176.61502916214059,12.507343278686905,-0.13857109526572012,9.9843695780195716e-6,1.5056327351493116e-7];
function lgamma(z){if(z<0.5)return Math.log(Math.PI/Math.sin(Math.PI*z))-lgamma(1-z);z-=1;let x=LG[0];for(let i=1;i<9;i++)x+=LG[i]/(z+i);const t=z+7.5;return 0.5*Math.log(2*Math.PI)+(z+0.5)*Math.log(t)-t+Math.log(x);}
const erf=x=>{const s=Math.sign(x);x=Math.abs(x);const t=1/(1+0.3275911*x);return s*(1-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-0.284496736)*t+0.254829592)*t*Math.exp(-x*x));};
const Phi=z=>0.5*(1+erf(z/Math.SQRT2));
// Log pmf at integer k for a family with overall mean m and parameters p.
function logPmf(fam,k,m,p){
 m=Math.max(m,0.01);
 if(k<0&&fam!=="dnorm")return -Infinity;
 if(fam==="poisson")return k*Math.log(m)-m-lgamma(k+1);
 if(fam==="negbin"||fam==="zinb"){const pi=fam==="zinb"?p.pi:0,mu=m/(1-pi),a=Math.max(p.alpha,1e-6),r=1/a;
  const nb=lgamma(k+r)-lgamma(r)-lgamma(k+1)+r*Math.log(r/(r+mu))+k*Math.log(mu/(r+mu));
  return k===0&&pi>0?Math.log(pi+(1-pi)*Math.exp(nb)):Math.log(1-pi)+nb;}
 if(fam==="dnorm"){const sd=Math.sqrt(Math.max(0.25,p.c*m+p.d*m*m)),hi=Phi((k+0.5-m)/sd),lo=k===0&&!p.neg?0:Phi((k-0.5-m)/sd);return Math.log(Math.max(1e-12,hi-lo));}
 throw Error("family");
}
// P(Y<=k) for integer k>=-1.
function cdf(fam,k,m,p){
 if(fam==="dnorm"){if(k<0&&!p.neg)return 0;const sd=Math.sqrt(Math.max(0.25,p.c*m+p.d*m*m));return Phi((k+0.5-m)/sd);}
 if(k<0)return 0;let s=0;for(let j=0;j<=k;j++)s+=Math.exp(logPmf(fam,j,m,p));return Math.min(1,s);
}
// Threshold probabilities for a mixture of components [{m,w}] sharing a family.
function thresholds(fam,comps,p,line){
 let lower=0,push=0;const fl=Math.ceil(line)-1;
 for(const {m,w} of comps){lower+=w*cdf(fam,fl,m,p);if(Number.isInteger(line))push+=w*Math.exp(logPmf(fam,line,m,p));}
 const higher=Math.max(0,1-lower-push);return {higher,lower,push,pHigher:higher+lower>0?higher/(higher+lower):null};
}
const mixLogPmf=(fam,comps,p,k)=>Math.log(Math.max(1e-12,comps.reduce((s,{m,w})=>s+w*Math.exp(logPmf(fam,k,m,p)),0)));
// Family parameters by maximum likelihood on a grid (conditional on the given means).
function fitFamily(fam,pairs){
 const s=pairs.length>6000?pairs.filter((_,i)=>i%Math.ceil(pairs.length/6000)===0):pairs;
 const ll=p=>s.reduce((t,{y,m})=>t+logPmf(fam,y,m,p),0);
 if(fam==="poisson")return {};
 if(fam==="dnorm"){let A=[[0,0],[0,0]],b=[0,0];for(const {y,m} of s){const e=(y-m)**2,x=[m,m*m];for(let i=0;i<2;i++){b[i]+=x[i]*e;for(let j=0;j<2;j++)A[i][j]+=x[i]*x[j];}}
  const det=A[0][0]*A[1][1]-A[0][1]*A[1][0];let c=det?(b[0]*A[1][1]-b[1]*A[0][1])/det:1,d=det?(A[0][0]*b[1]-A[1][0]*b[0])/det:0;
  if(d<0){d=0;c=b[0]/A[0][0];}if(c<0){c=0;d=b[1]/A[1][1];}return {c:Math.max(c,0),d:Math.max(d,0),neg:pairs.some(x=>x.y<0)};}
 const alphas=[0.001,0.01,0.03,0.06,0.1,0.15,0.25,0.4,0.6,1,1.5],pis=fam==="zinb"?[0.02,0.05,0.1,0.15,0.2,0.3,0.4]:[0];
 let best=null;for(const alpha of alphas)for(const pi of pis){const v=ll({alpha,pi});if(!best||v>best.v)best={alpha,pi,v};}
 return {alpha:best.alpha,pi:best.pi};
}
// ---------- context ----------
// Team event index: per team, its events in time order with each appearing player's workload.
function teamIndex(finals){
 const by=new Map();
 for(const v of finals){if(v.officialFinal!==true)continue;const tm=canonicalTeam(v.sport,v.team);if(!tm)continue;const k=v.sport+"|"+tm;
  const m=by.get(k)??by.set(k,new Map()).get(k);const e=m.get(v.eventId)??m.set(v.eventId,{startAt:v.startAt,availableAt:v.availableAt,players:new Map()}).get(v.eventId);
  if(dt(v.availableAt)>dt(e.availableAt))e.availableAt=v.availableAt;
  const w=v.workload&&finite(v.workload.value)&&(v.workload.unit==="minutes"||v.workload.unit==="ice_minutes")?v.workload.value:null;
  if(!e.players.has(v.playerId)||w!==null)e.players.set(v.playerId,w);}
 return new Map([...by].map(([k,m])=>[k,[...m.values()].sort((a,b)=>dt(a.startAt)-dt(b.startAt))]));
}
// Participation share over the team's last 10 events, and the share of rotation playing time (players who played in at
// least 5 of those) missing from the team's most recent game. Only events before t (and available by asOf) are used.
function availability(tix,sport,team,playerId,t,asOf=null){
 const s=tix.get(sport+"|"+canonicalTeam(sport,team));if(!s)return {partRate:null,missingLoad:null};
 let hi=s.length;while(hi>0&&!(dt(s[hi-1].startAt)<t&&(asOf===null||dt(s[hi-1].availableAt)<=asOf)))hi--;
 const last=s.slice(Math.max(0,hi-10),hi);if(last.length<3)return {partRate:null,missingLoad:null};
 const partRate=last.filter(e=>e.players.has(playerId)).length/last.length;
 if(sport==="NFL")return {partRate,missingLoad:null};
 const tot=new Map(),cnt=new Map();for(const e of last)for(const [p,w] of e.players)if(w>0){tot.set(p,(tot.get(p)??0)+w);cnt.set(p,(cnt.get(p)??0)+1);}
 let all=0,miss=0;const prev=last[last.length-1];
 for(const [p,w] of tot){if(p===playerId||cnt.get(p)<5)continue;const avg=w/cnt.get(p);all+=avg;if(!prev.players.has(p))miss+=avg;}
 return {partRate,missingLoad:all>0?miss/all:null};
}
// Head-to-head v3: prior games against this opponent within two years, only while on the current team (roster
// changes reset it), weighted by recency (one-year half-life) and shrunk with 5 pseudo-games toward the season mean.
function h2hTerm(sport,prior,opponent,team,t,season,valueOf=x=>x.value){
 const o=canonicalTeam(sport,opponent),tm=canonicalTeam(sport,team);if(!o||!tm||!finite(season))return 0;
 let w=0,s=0;for(const x of prior){const age=(t-dt(x.startAt))/DAY;if(age>730)break;if(canonicalTeam(sport,x.opponent)!==o||canonicalTeam(sport,x.team)!==tm)continue;
  const v=valueOf(x);if(!finite(v))continue;const k=2**(-age/365);w+=k;s+=k*v;}
 return w?w/(w+5)*(s/w-season):0;
}
const isLoad=x=>x.workload&&finite(x.workload.value)&&x.workload.value>0;
// All v3 features for one target. `ctx` carries opponent/dvp factors, team share, rest, venue, availability.
function features3(sport,prior,team,opponent,t,ctx){
 const f=v2.features(sport,prior,ctx);if(!f)return null;
 const av=ctx.avail??{};
 f.h2h3=h2hTerm(sport,prior,opponent,team,t,f.season);
 f.partRate=finite(av.partRate)?f.season*(av.partRate-1):0;
 f.missingLoad=finite(av.missingLoad)?f.season*av.missingLoad:0;
 const c=ctx.nba??{},rel=x=>finite(x)?x-1:0;
 f.zoneEff=f.season*rel(c.zoneEff);f.zoneFreq=f.season*rel(c.zoneFreq);f.usageTrend=f.season*rel(c.usageTrend);
 f.starterShift=finite(c.starterShift)?f.season*c.starterShift:0;f.paceRatio=f.season*rel(c.paceRatio);
 const h=ctx.nhl??{},ppx=finite(h.ppShare)&&finite(h.oppPenalty)?h.ppShare*(h.oppPenalty-1):0;
 f.goalieAdj=f.season*rel(h.goalie);f.ppExposure=f.season*ppx;
 const nf=ctx.nfl??{};f.snapTrend=f.season*rel(nf.snapTrend);
 // Workload and conversion features (null when the market has no workload history).
 const wk=prior.filter(isLoad).slice(0,20);let w=null,r=null;
 if(wk.length>=MIN_PRIOR){const L=wk.map(x=>x.workload.value),wLong=mean(L),rates=wk.map(x=>x.value/x.workload.value),rDecay=decayMean(rates),rLong=mean(rates);
  const vs=ctx.venue==="home"?1:ctx.venue==="away"?-1:0;
  w={wM3:mean(L.slice(0,3)),wM5:mean(L.slice(0,5)),wM10:mean(L.slice(0,10)),wLong,wPart:finite(av.partRate)?wLong*(av.partRate-1):0,wMissing:finite(av.missingLoad)?wLong*av.missingLoad:0,
   wB2B:f.restB2B?wLong:0,wVenue:vs*wLong,wStarter:finite(c.starterShift)?wLong*c.starterShift:0,wPace:wLong*rel(c.paceRatio),wSnap:wLong*rel(nf.snapTrend),unit:wk[0].workload.unit};
  r={rDecay,rLong,rOpp:rDecay*((ctx.opponentFactor??1)-1),rDvp:finite(ctx.dvpFactor)?rDecay*(ctx.dvpFactor-1):0,
   rH2h:h2hTerm(sport,wk,opponent,team,t,rDecay,x=>x.value/x.workload.value),rVenue:vs*rDecay,rZone:rDecay*rel(c.zoneEff),rUsage:rDecay*rel(c.usageTrend),rPace:rDecay*rel(c.paceRatio),rGoalie:rDecay*rel(h.goalie),rPP:rDecay*ppx};}
 return {f,w,r};
}
// ---------- training ----------
// NFL game start by event id, from the finals themselves.
const startsCache=new WeakMap();
function nflStarts(finals){if(!startsCache.has(finals)){const m=new Map();for(const v of finals)if(v.sport==="NFL")m.set(String(v.eventId),dt(v.startAt));startsCache.set(finals,id=>m.get(String(id)));}return startsCache.get(finals);}
function trainingRows(finals,{cutMs,markets,nba=null,nhl=null,nfl=null}){
 const startOf=nflStarts(finals);
 const base=v2.trainingRows(finals,{cutMs:-Infinity,markets});// team opportunity series only (v2 definition); no v2 rows built
 const want=new Set(markets),byPM=new Map(),tix=teamIndex(finals);
 for(const v of finals){if(v.officialFinal!==true||!Number.isSafeInteger(v.value)||!want.has(v.sport+"|"+v.market))continue;const k=v.sport+"|"+v.market+"|"+v.playerId;(byPM.get(k)??byPM.set(k,[]).get(k)).push(v);}
 const opp=opponentAllowance(finals,want),posAt=positionAllowanceFrom(finals);
 // Rows are built one market at a time on request (and not cached) to bound memory.
 const byMarket=new Map();for(const [k,arr] of byPM){const mk=k.split("|").slice(0,2).join("|");(byMarket.get(mk)??byMarket.set(mk,[]).get(mk)).push(arr);}
 const rowsFor=mk=>{const out=[];
 for(const arr of byMarket.get(mk)??[]){const s=[...arr].sort((a,b)=>dt(b.startAt)-dt(a.startAt));
  for(let i=0;i<s.length;i++){const v=s[i],t=dt(v.startAt);if(!(t<cutMs))continue;
   const prior=[],seen=new Set([v.eventId]);for(let j=i+1;j<s.length&&prior.length<82;j++){if(seen.has(s[j].eventId)||!(dt(s[j].startAt)<t))continue;seen.add(s[j].eventId);prior.push(s[j]);}
   const ctx={opponentFactor:opp(v),teamShare:v2.teamShareAt(v,prior,base.teamSeries,base.tKey),restDays:prior[0]?(t-dt(prior[0].startAt))/DAY:null,venue:v.venue??v.venueV2??null,
    opponentCode:v.opponent??null,dvpFactor:posAt(v.sport,v.market,v.positionV2??null,v.opponent,t),avail:availability(tix,v.sport,v.team,v.playerId,t),nba:v.sport==="NBA"&&nba?nba.features(String(v.playerId),v.opponent,t,null):null,nhl:v.sport==="NHL"&&nhl?nhl.features(String(v.playerId),v.opponent,t,null):null,nfl:v.sport==="NFL"&&nfl?nfl.features(String(v.playerId),t,null,startOf):null};
   const x=features3(v.sport,prior,v.team,v.opponent,t,ctx);if(!x)continue;
   out.push({...x,y:v.value,W:isLoad(v)?v.workload.value:(v.workload&&v.workload.value===0?0:null),t});}}
 return out.sort((a,b)=>a.t-b.t);};
 return {rowsFor,startOf,markets:[...byMarket.keys()],teamSeries:base.teamSeries,tKey:base.tKey,tix,opp};
}
// Same definition as v2's position allowance (120 days, 40 pseudo-rows), rebuilt here from started games.
function positionAllowanceFrom(finals,clockOf=v=>dt(v.startAt)){
 const by=new Map();
 for(const v of finals){const g=v.positionV2;if((g!=="F"&&g!=="G")||v.officialFinal!==true)continue;const o=canonicalTeam(v.sport,v.opponent);if(!o)continue;
  const k=v.sport+"|"+v.market+"|"+g;const x=by.get(k)??by.set(k,{all:[],opp:new Map()}).get(k);const c=clockOf(v);if(!finite(c))continue;x.all.push([c,v.value]);(x.opp.get(o)??x.opp.set(o,[]).get(o)).push([c,v.value]);}
 const prep=a=>{a.sort((p,q)=>p[0]-q[0]);const ps=[0];for(const [,v] of a)ps.push(ps[ps.length-1]+v);return {t:a.map(x=>x[0]),ps};};
 const idx=new Map([...by].map(([k,x])=>[k,{all:prep(x.all),opp:new Map([...x.opp].map(([o,a])=>[o,prep(a)]))}]));
 const lb=(arr,t)=>{let lo=0,hi=arr.length;while(lo<hi){const m=(lo+hi)>>1;if(arr[m]<t)lo=m+1;else hi=m;}return lo;};
 const win=(p,t)=>{const i=lb(p.t,t-120*DAY),j=lb(p.t,t);return [p.ps[j]-p.ps[i],j-i];};
 return (sport,market,group,opp,t)=>{if(group!=="F"&&group!=="G")return null;const x=idx.get(sport+"|"+market+"|"+group),o=canonicalTeam(sport,opp);if(!x||!o)return null;
  const [S,N]=win(x.all,t);const p=x.opp.get(o);if(N<50||!(S>0)||!p)return null;const [s,n]=win(p,t);if(!n)return null;return Math.min(1.5,Math.max(0.67,(s+40*S/N)/((n+40)*S/N)));};
}
// Opponent allowance at time t: 120-day window per market, shrunk with 40 pseudo-rows (v2 definition), started games only.
function opponentAllowance(finals,want){
 const by=new Map();
 for(const v of finals){if(v.officialFinal!==true||!want.has(v.sport+"|"+v.market))continue;const o=canonicalTeam(v.sport,v.opponent);if(!o)continue;
  const k=v.sport+"|"+v.market;const x=by.get(k)??by.set(k,{all:[],opp:new Map()}).get(k);x.all.push([dt(v.startAt),v.value]);(x.opp.get(o)??x.opp.set(o,[]).get(o)).push([dt(v.startAt),v.value]);}
 const prep=a=>{a.sort((p,q)=>p[0]-q[0]);const ps=[0];for(const [,v] of a)ps.push(ps[ps.length-1]+v);return {t:a.map(x=>x[0]),ps};};
 const idx=new Map([...by].map(([k,x])=>[k,{all:prep(x.all),opp:new Map([...x.opp].map(([o,a])=>[o,prep(a)]))}]));
 const lb=(arr,t)=>{let lo=0,hi=arr.length;while(lo<hi){const m=(lo+hi)>>1;if(arr[m]<t)lo=m+1;else hi=m;}return lo;};
 const win=(p,t)=>{const i=lb(p.t,t-120*DAY),j=lb(p.t,t);return [p.ps[j]-p.ps[i],j-i];};
 return (v,t=dt(v.startAt))=>{const x=idx.get(v.sport+"|"+v.market),o=canonicalTeam(v.sport,v.opponent);if(!x||!o)return 1;const [S,N]=win(x.all,t);const p=x.opp.get(o);
  if(N<50||!(S>0)||!p)return 1;const [s,n]=win(p,t);return Math.min(1.5,Math.max(0.67,(s+40*S/N)/((n+40)*S/N)));};
}
// Weighted ridge; penalty and intercept form chosen on the last 20% of the fit slice.
function fitRidge(rows,X,Y,Wt=()=>1){
 const cut=Math.floor(rows.length*0.8),a=rows.slice(0,cut),b=rows.slice(cut);let best=null;
 for(const intercept of [true,false])for(const l of [1e-4,1e-3,1e-2,0.1]){
  const xs=a.map(r=>{const x=X(r);x[0]=intercept?1:0;const s=Math.sqrt(Wt(r));return x.map(v=>v*s);}),w=v2.ridge(xs,a.map(r=>Y(r)*Math.sqrt(Wt(r))),l);if(!w)continue;
  const e=b.reduce((t,r)=>{const x=X(r);x[0]=intercept?1:0;return t+Wt(r)*(Math.max(0,dot(w,x))-Y(r))**2;},0)/Math.max(1,b.length);if(!best||e<best.e)best={l,e,intercept};}
 if(!best)return null;
 const w=v2.ridge(rows.map(r=>{const x=X(r);x[0]=best.intercept?1:0;const s=Math.sqrt(Wt(r));return x.map(v=>v*s);}),rows.map(r=>Y(r)*Math.sqrt(Wt(r))),best.l);
 return w?{w,intercept:best.intercept,lambda:best.l}:null;
}
const vecOf=(names,o,intercept)=>[intercept?1:0,...names.map(k=>o[k])];
// Fit the structural pieces for one market on rows (sorted by time); `names` restricts features for ablations.
function fitPieces(rows,names){
 const dn=DIRECT.filter(k=>names.includes(k)),wn=WORK.filter(k=>names.includes(k)),rn=RATE.filter(k=>names.includes(k));
 const direct=fitRidge(rows,r=>vecOf(dn,r.f,true),r=>r.y);if(!direct)return null;direct.names=dn;
 let two=null;const wr=rows.filter(r=>r.w&&r.r&&finite(r.W));
 if(wr.length>=MIN_TRAIN&&wn.length&&rn.length){
  const work=fitRidge(wr,r=>vecOf(wn,r.w,true),r=>r.W),pos=wr.filter(r=>r.W>0),rate=fitRidge(pos,r=>vecOf(rn,r.r,true),r=>r.y/r.W,r=>r.W);
  if(work&&rate&&pos.length>=MIN_TRAIN){work.names=wn;rate.names=rn;
   // Empirical workload uncertainty: ten equal-weight quantile nodes of the ratio actual/predicted workload (keeps the
   // left skew of early exits and blowouts instead of assuming a symmetric normal).
   const ratios=wr.map(r=>r.W/Math.max(0.5,dot(work.w,vecOf(wn,r.w,work.intercept)))).sort((x,y)=>x-y);
   const nodes=Array.from({length:10},(_,i)=>ratios[Math.min(ratios.length-1,Math.floor((i+0.5)/10*ratios.length))]);
   const rel=Math.sqrt(mean(ratios.map(q=>(q-1)**2)));
   const unit=wr[0].w.unit,coupled=/^(attempts|carries|targets|fg_att|pat_att)$/.test(unit);
   two={work,rate,relSd:Math.min(1.5,rel),nodes,unit,coupled};}}
 return {direct,two};
}
const directMean=(P,x)=>Math.max(0.05,dot(P.direct.w,vecOf(P.direct.names,x.f,P.direct.intercept)));
function comps(P,x,structure){
 if(structure==="direct"||!P.two||!x.w||!x.r)return [{m:directMean(P,x),w:1}];
 const Wh=Math.max(0.5,dot(P.two.work.w,vecOf(P.two.work.names,x.w,P.two.work.intercept))),R=Math.max(0,dot(P.two.rate.w,vecOf(P.two.rate.names,x.r,P.two.rate.intercept)));
 return P.two.nodes.map(q=>({m:Math.max(0.05,R*Wh*q),w:0.1}));
}
// Conditional means used to fit family dispersion: direct mean, or rate x ACTUAL workload (dispersion given workload).
const condMean=(P,x,structure)=>structure==="direct"||!P.two||!x.r||!finite(x.W)?directMean(P,x):Math.max(0.05,Math.max(0,dot(P.two.rate.w,vecOf(P.two.rate.names,x.r,P.two.rate.intercept)))*x.W);
// Market model: structure and family chosen on the last 20% of training time (threshold Brier; log score reported).
function fitMarket3(rows,names=MODEL_NAMES,{forceStructure=null,forceFamily=null}={}){
 const s=[...rows].sort((a,b)=>a.t-b.t).slice(-MAX_TRAIN);if(s.length<MIN_TRAIN)return null;
 const cut=Math.floor(s.length*0.8),a=s.slice(0,cut),b=s.slice(cut);
 const Pa=fitPieces(a,names);if(!Pa)return null;
 // Markets with negative outcomes (yardage) only admit the discretized normal: count families have no negative support.
 const negative=s.some(x=>x.y<0);
 const structures=forceStructure?[forceStructure]:Pa.two?["direct","twoStage"]:["direct"],fams=forceFamily?[forceFamily]:negative?["dnorm"]:FAMILIES;
 const scores={};let best=null;
 for(const st of structures)for(const fam of fams){
  const par=fitFamily(fam,a.filter(x=>st==="direct"||finite(x.W)).map(x=>({y:x.y,m:condMean(Pa,x,st)})));
  const ls=mean(b.map(x=>mixLogPmf(fam,comps(Pa,x,st),par,x.y)));
  // Threshold Brier at proxy lines near the centre (recent-10 and season means), where offered lines sit.
  let bs=0,bn=0;for(const x of b){const c=comps(Pa,x,st);for(const L of [Math.floor(x.f.m10)+0.5,Math.floor(x.f.season)+0.5]){const q=thresholds(fam,c,par,L).pHigher;if(finite(q)){bs+=(q-(x.y>L?1:0))**2;bn++;}}}
  const br=bn?bs/bn:NaN;scores[st+"/"+fam]={logScore:finite(ls)?Math.round(ls*1e4)/1e4:null,thresholdBrier:finite(br)?Math.round(br*1e5)/1e5:null};
  // Selection: lowest validation threshold Brier among candidates with a finite log score (pre-specified).
  if(finite(ls)&&finite(br)&&(!best||br<best.br))best={structure:st,family:fam,ls,br};}
 if(!best)return null;
 const P=fitPieces(s,names);if(!P)return null;
 const structure=best.structure==="twoStage"&&!P.two?"direct":best.structure;
 const params=fitFamily(best.family,s.filter(x=>structure==="direct"||finite(x.W)).map(x=>({y:x.y,m:condMean(P,x,structure)})));
 return {P,structure,family:best.family,params,validationLogScore:scores,trainRows:s.length};
}
function predict(M,x,line){
 const c=comps(M.P,x,M.structure),mu=c.reduce((t,{m,w})=>t+m*w,0);
 const th=Number.isFinite(line)?thresholds(M.family,c,M.params,line):null;
 // Predictive spread: variance of the mixture (law of total variance, family conditional variance).
 const cv=m=>M.family==="poisson"?m:M.family==="dnorm"?Math.max(0.25,M.params.c*m+M.params.d*m*m):M.family==="negbin"?m+M.params.alpha*m*m:
  (()=>{const pi=M.params.pi,u=m/(1-pi);return (1-pi)*(u+M.params.alpha*u*u)+pi*(1-pi)*u*u;})();
 const sd=Math.sqrt(c.reduce((t,{m,w})=>t+w*(cv(m)+(m-mu)**2),0));
 return {mu,sd,comps:c,...th};
}
const logScore=(M,x,y)=>mixLogPmf(M.family,comps(M.P,x,M.structure),M.params,y);
// ---------- forecasts ----------
function forecastFeatures3(g,idx,{opponentFactor,teamSeries,tKey,tix,nba=null,nhl=null,nfl=null,startOf=null}){
 const t=dt(g.asOf),all=idx.byPlayer.get(JSON.stringify([g.sport,g.market,g.playerId]))??[],seen=new Set([g.eventId]),prior=[];
 for(const v of all){if(seen.has(v.eventId)||!(dt(v.availableAt)<=t)||!(dt(v.startAt)<t))continue;seen.add(v.eventId);prior.push(v);if(prior.length>=82)break;}
 if(!idx.positionAllowanceV4){const all=[];for(const arr of idx.byPlayer.values())all.push(...arr);idx.positionAllowanceV4=positionAllowanceFrom(all,v=>dt(v.availableAt));}
 const fpa=idx.positionAllowanceV4;
 const ctx={opponentFactor,teamShare:v2.teamShareAt({...g},prior,teamSeries,tKey,t),restDays:prior[0]?(dt(g.startAt)-dt(prior[0].startAt))/DAY:null,
  venue:g.venue??v2.venueOf(g)??v2.scheduleVenue(idx,g),opponentCode:g.opponent??null,dvpFactor:fpa(g.sport,g.market,prior.find(x=>x.positionV2)?.positionV2??null,g.opponent,t),
  avail:availability(tix,g.sport,g.team,g.playerId,dt(g.startAt),t),nba:g.sport==="NBA"&&nba?nba.features(String(g.playerId),g.opponent,dt(g.startAt),t):null,nhl:g.sport==="NHL"&&nhl?nhl.features(String(g.playerId),g.opponent,dt(g.startAt),t):null,nfl:g.sport==="NFL"&&nfl&&startOf?nfl.features(String(g.playerId),dt(g.startAt),t,startOf):null};
 return features3(g.sport,prior,g.team,g.opponent,dt(g.startAt),ctx);
}
const ALL_NAMES=[...DIRECT,...WORK,...RATE];
// Development decisions (recorded once, 2026-12-09, before freezing): availability and head-to-head are computed and
// reported but are not model inputs. Evidence: graded development ablation (run 48194135123) availability -0.00073 and
// head-to-head -0.00006 Brier; historical development (data/challenger-v3-history-development.json) log score
// availability -0.00021, head-to-head -0.00001.
const EXCLUDED=[...GROUPS.availability,...GROUPS.headToHead];
const MODEL_NAMES=ALL_NAMES.filter(k=>!EXCLUDED.includes(k));
module.exports={REVISION_LABEL:"full-context-v4",DIRECT,WORK,RATE,GROUPS,FAMILIES,ALL_NAMES,MODEL_NAMES,EXCLUDED,logPmf,cdf,thresholds,fitFamily,availability,teamIndex,h2hTerm,features3,
 trainingRows,fitMarket3,predict,logScore,forecastFeatures3,opponentAllowance,positionAllowanceFrom,lgamma};
