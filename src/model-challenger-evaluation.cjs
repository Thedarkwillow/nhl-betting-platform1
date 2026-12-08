"use strict";
// Chronological challenger evaluation over decided, immutable paper forecasts.
// Every challenger is recomputed from official finals that were available before the forecast's own freeze clock,
// so no row sees its own result or anything published after it was frozen. Hyperparameters are fitted only on the
// earliest slates; the latest slates are an untouched holdout. Counts and aggregate metrics only; nothing is promoted.
const KIND="public_model_challenger_evaluation_v1";
const dt=x=>typeof x==="string"?Date.parse(x):NaN;
const finite=x=>typeof x==="number"&&Number.isFinite(x);
const clamp=p=>Math.min(1-1e-4,Math.max(1e-4,p));
const HALF_LIFE=8;
const dedupeKey=r=>JSON.stringify([r.platform,r.sport,r.market,r.period,r.eventId,r.playerId,r.line,r.tier]);
function slateOf(asOf){
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(asOf)).map(x=>[x.type,x.value]));
 return p.year+"-"+p.month+"-"+p.day;
}
const normHigher=p=>p&&finite(p.higher)&&finite(p.lower)&&p.higher+p.lower>0?p.higher/(p.higher+p.lower):null;
// --- distributions -------------------------------------------------------------------------------------------
function lgamma(x){
 const g=[676.5203681218851,-1259.1392167224028,771.32342877765313,-176.61502916214059,12.507343278686905,-0.13857109526572012,9.9843695780195716e-6,1.5056327351493116e-7];
 if(x<0.5)return Math.log(Math.PI/Math.abs(Math.sin(Math.PI*x)))-lgamma(1-x);
 x-=1;let a=0.99999999999980993;const t=x+7.5;
 for(let i=0;i<8;i++)a+=g[i]/(x+i+1);
 return 0.5*Math.log(2*Math.PI)+(x+0.5)*Math.log(t)-t+Math.log(a);
}
function countPmf(k,mu,v){
 if(k<0)return 0;
 if(!(v>mu*1.05))return Math.exp(k*Math.log(mu)-mu-lgamma(k+1));
 const r=mu*mu/(v-mu),p=r/(r+mu);
 return Math.exp(lgamma(k+r)-lgamma(r)-lgamma(k+1)+r*Math.log(p)+k*Math.log(1-p));
}
function erf(x){const s=Math.sign(x);x=Math.abs(x);const t=1/(1+0.3275911*x);
 return s*(1-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-0.284496736)*t+0.254829592)*t*Math.exp(-x*x));}
const phi=z=>0.5*(1+erf(z/Math.SQRT2));
// P(X>line) and P(X<line) for an integer-valued statistic; an integer line can push.
function sides(mu,v,line){
 if(!(mu>=0)||!finite(v))return null;
 let above,below;
 if(mu>15||mu<0){
  const sd=Math.sqrt(Math.max(v,1));
  above=1-phi((Math.floor(line)+0.5-mu)/sd);below=phi((Math.ceil(line)-0.5-mu)/sd);
 }else{
  let cdfBelow=0;for(let k=0;k<Math.ceil(line);k++)cdfBelow+=countPmf(k,Math.max(mu,0.01),v);
  const at=Number.isInteger(line)?countPmf(line,Math.max(mu,0.01),v):0;
  below=cdfBelow;above=Math.max(0,1-cdfBelow-at);
 }
 return above+below>0?above/(above+below):null;
}
function weightedMoments(values,weights){
 let w=0,m=0;for(let i=0;i<values.length;i++){w+=weights[i];m+=weights[i]*values[i];}
 if(!(w>0))return null;m/=w;
 let v=0;for(let i=0;i<values.length;i++)v+=weights[i]*(values[i]-m)**2;
 return {mean:m,var:v/w*(values.length/Math.max(values.length-1,1)),w};
}
const decay=n=>Array.from({length:n},(_,i)=>2**(-i/HALF_LIFE));
// --- context built strictly from finals available before the freeze -------------------------------------------
function indexHistory(finals){
 const byPlayer=new Map(),byMarket=new Map();
 for(const v of finals){
  if(v.officialFinal!==true||!Number.isSafeInteger(v.value))continue;
  const k=JSON.stringify([v.sport,v.market,v.playerId]);(byPlayer.get(k)??byPlayer.set(k,[]).get(k)).push(v);
  const m=JSON.stringify([v.sport,v.market]);(byMarket.get(m)??byMarket.set(m,[]).get(m)).push(v);
 }
 // Team opportunity totals per game (targets, carries, attempts...), each player counted once per unit and game.
 const teamGames=new Map(),counted=new Set();
 for(const v of finals){
  const team=canonicalTeam(v.sport,v.team),w=v.workload;
  if(!team||!w||!Number.isFinite(w.value)||w.value<0)continue;
  const once=JSON.stringify([v.sport,w.unit,v.eventId,v.playerId]);if(counted.has(once))continue;counted.add(once);
  const k=JSON.stringify([v.sport,w.unit,team]),m=teamGames.get(k)??teamGames.set(k,new Map()).get(k),g=m.get(v.eventId)??{eventId:v.eventId,startAt:v.startAt,availableAt:v.availableAt,total:0,opponent:canonicalTeam(v.sport,v.opponent)};
  g.total+=w.value;if(dt(v.availableAt)>dt(g.availableAt))g.availableAt=v.availableAt;m.set(v.eventId,g);
 }
 const teamSeries=new Map([...teamGames].map(([k,m])=>[k,[...m.values()].sort((a,b)=>dt(b.startAt)-dt(a.startAt))]));
 for(const a of byPlayer.values()){a.sort((x,y)=>dt(y.startAt)-dt(x.startAt));
  // Days of rest before each game, from the player's previous distinct game in the same market history.
  for(let i=0;i<a.length;i++){const prev=a.slice(i+1).find(x=>x.eventId!==a[i].eventId);a[i].restDays=prev?(dt(a[i].startAt)-dt(prev.startAt))/86400000:null;}}
 for(const a of byMarket.values())a.sort((x,y)=>dt(x.availableAt)-dt(y.availableAt));
 return {byPlayer,byMarket,teamSeries};
}
function priorGames(idx,r){
 const t=dt(r.asOf),all=idx.byPlayer.get(JSON.stringify([r.sport,r.market,r.playerId]))??[],seen=new Set(),out=[];
 for(const v of all){if(v.eventId===r.eventId||!(dt(v.availableAt)<=t)||!(dt(v.startAt)<t)||seen.has(v.eventId))continue;seen.add(v.eventId);out.push(v);if(out.length>=20)break;}
 return out;
}
// Opponent allowance relative to the market average over the prior 120 days, shrunk toward 1 by 40 pseudo-rows.
// mode "canonical" joins through the shared team identity registry; mode "raw" compares provider codes literally.
const {canonicalTeam}=require("./team-identity-registry.cjs");
const teamKey=(sport,code,mode)=>mode==="raw"?(typeof code==="string"&&code?code:null):canonicalTeam(sport,code);
function opponentFactor(idx,r,mode="canonical"){
 if(typeof r.opponent!=="string"||!r.opponent)return {factor:1,rows:0,reason:"missing_opponent"};
 const want=teamKey(r.sport,r.opponent,mode);
 if(!want)return {factor:1,rows:0,reason:"opponent_code_unresolved",code:r.opponent};
 const t=dt(r.asOf),from=t-120*86400000,rows=idx.byMarket.get(JSON.stringify([r.sport,r.market]))??[];
 let S=0,N=0,So=0,No=0,seenCodes=0;
 for(const v of rows){const a=dt(v.availableAt);if(a>t)break;if(dt(v.startAt)<from)continue;S+=v.value;N++;
  const k=teamKey(v.sport,v.opponent,mode);if(k)seenCodes++;if(k===want){So+=v.value;No++;}}
 if(N===0)return {factor:1,rows:0,reason:"no_prior_market_finals"};
 if(N<50||!(S>0))return {factor:1,rows:No,reason:"market_history_sparse"};
 if(No===0)return {factor:1,rows:0,reason:seenCodes===0?"finals_lack_opponent_codes":"no_prior_games_vs_opponent"};
 const mean=S/N,K=40;
 return {factor:Math.min(1.5,Math.max(0.67,(So+K*mean)/((No+K)*mean))),rows:No,reason:"matched"};
}
function workloadShare(r,h,idx){
 const team=canonicalTeam(r.sport,r.team);if(!team)return null;
 const g=h.filter(x=>x.workload&&finite(x.workload.value)&&x.workload.value>=0&&canonicalTeam(x.sport,x.team)===team).slice(0,10);
 if(g.length<5)return null;
 const unit=g[0].workload.unit,series=idx.teamSeries.get(JSON.stringify([r.sport,unit,team]))??[],t=dt(r.asOf);
 const prior=series.filter(x=>dt(x.availableAt)<=t&&dt(x.startAt)<t&&x.eventId!==r.eventId);
 const byEvent=new Map(prior.map(x=>[x.eventId,x.total]));
 const shares=[],rates=[];
 for(const x of g){const tot=byEvent.get(x.eventId);if(!(tot>0))continue;shares.push(x.workload.value/tot);if(x.workload.value>0)rates.push(x.value/x.workload.value);}
 if(shares.length<5||!rates.length)return null;
 const shareW=weightedMoments(shares,decay(shares.length)).mean,volume=weightedMoments(prior.slice(0,8).map(x=>x.total),decay(Math.min(8,prior.length))).mean;
 // Rate shrunk toward the player's own long-run rate with 10 pseudo-opportunities from the full prior sample.
 const opp=g.reduce((s,x)=>s+x.workload.value,0),val=g.reduce((s,x)=>s+x.value,0),rate=opp>0?val/opp:0;
 const recentRate=weightedMoments(rates,decay(rates.length)).mean,mu=shareW*volume*((recentRate*opp/2+rate*10)/(opp/2+10));
 return finite(mu)&&mu>=0?{mu,games:shares.length}:null;
}
function restCategory(sport,days){
 if(!Number.isFinite(days))return null;
 if(sport==="NFL")return days<6?"short_week":days>9?"long_rest":"normal";
 return days<=1.5?"back_to_back":"rested";
}
// League rest factor per sport and market: mean value in this rest category over the overall mean, using finals
// available before the freeze (last 365 days), shrunk toward 1 by 200 pseudo-rows. Cached per freeze day.
const restCache=new Map();
function restFactor(idx,r,cat){
 const day=String(r.asOf).slice(0,10),k=JSON.stringify([r.sport,r.market,cat,day]);if(restCache.has(k))return restCache.get(k);
 const t=dt(r.asOf),from=t-365*86400000,rows=idx.byMarket.get(JSON.stringify([r.sport,r.market]))??[];let S=0,N=0,Sc=0,Nc=0;
 for(const v of rows){if(dt(v.availableAt)>t)break;if(dt(v.startAt)<from||!Number.isFinite(v.restDays))continue;S+=v.value;N++;if(restCategory(r.sport,v.restDays)===cat){Sc+=v.value;Nc++;}}
 const f=N>=200&&S>0?Math.min(1.25,Math.max(0.8,(Sc+200*S/N)/((Nc+200)*S/N))):1,out={factor:f,rows:Nc};restCache.set(k,out);return out;
}
function challengers(r,idx){
 const h=priorGames(idx,r);
 const o=opponentFactor(idx,r),oRaw=opponentFactor(idx,r,"raw");
 const out={champion:normHigher(r.probability),historicalFrequency:normHigher(r.baseline),priorGames:h.length,opponentRows:o.rows,workloadRows:0,
  opponentJoin:{canonical:o.reason,raw:oRaw.reason,code:o.code??null}};
 if(h.length<7)return out;
 const vals=h.map(x=>x.value),w=decay(h.length);
 const season=weightedMoments(vals,w);
 out.distribution=sides(season.mean,season.var,r.line);
 const recent=weightedMoments(vals.slice(0,5),Array(Math.min(5,vals.length)).fill(1));
 // Recent form moves the mean only; dispersion comes from the longer sample.
 out.recentForm=sides(recent.mean,season.var*(recent.mean/Math.max(season.mean,1e-6)||1),r.line);
 out.matchupAdjusted=sides(season.mean*o.factor,season.var*o.factor,r.line);
 out.matchupAdjustedRawCodes=sides(season.mean*oRaw.factor,season.var*oRaw.factor,r.line);
 const prevStart=h[0]?dt(h[0].startAt):NaN,cat=restCategory(r.sport,(dt(r.startAt)-prevStart)/86400000);
 if(cat){const rf=restFactor(idx,r,cat);out.restCategory=cat;out.restAdjusted=sides(season.mean*rf.factor,season.var*rf.factor,r.line);}
 // Workload share: player share of team opportunities x team volume (last 8 team games) x shrunk per-opportunity rate.
 // NHL strength exposure: shots per weighted minute (power-play minute counted as 2 even-strength minutes, a stated
 // assumption) times the last-5 weighted exposure; only splits archived before the freeze clock are used.
 if(r.sport==="NHL"){const t=dt(r.asOf),sp=h.filter(x=>x.special&&dt(x.special.availableAt)<=t);
  if(sp.length>=5){const ex=x=>(x.special.ev+2*x.special.pp)/60,tot=sp.reduce((s,x)=>s+ex(x),0),val=sp.reduce((s,x)=>s+x.value,0);
   if(tot>0){const proj=sp.slice(0,5).reduce((s,x)=>s+ex(x),0)/Math.min(5,sp.length),mu=val/tot*proj;
    out.specialTeamsExposure=sides(mu,season.var*(mu/Math.max(season.mean,1e-6)||1),r.line);out.specialTeamsGames=sp.length;}}}
 // Experimental, licence-separated: present only when the caller attached participation snap counts (FTN via nflverse).
 // Per-snap rate (shrunk toward the player's long-run rate) x projected snap share x team offensive plays.
 if(r.sport==="NFL"){const t=dt(r.asOf),sp=h.filter(x=>x.snaps&&dt(x.snaps.availableAt)<=t&&x.snaps.player>0&&x.snaps.teamPlays>0).slice(0,10);
  if(sp.length>=5){const sn=sp.reduce((a,x)=>a+x.snaps.player,0),val=sp.reduce((a,x)=>a+x.value,0),rate=val/sn;
   const recent=sp.slice(0,5),rr=recent.reduce((a,x)=>a+x.value,0)/Math.max(1,recent.reduce((a,x)=>a+x.snaps.player,0));
   const shareW=weightedMoments(recent.map(x=>x.snaps.player/x.snaps.teamPlays),decay(recent.length)).mean,plays=weightedMoments(sp.slice(0,8).map(x=>x.snaps.teamPlays),decay(Math.min(8,sp.length))).mean;
   const mu=shareW*plays*((rr*60+rate*sn)/(60+sn));
   if(finite(mu)&&mu>=0){out.snapShareFTN=sides(mu,season.var*(mu/Math.max(season.mean,1e-6)||1),r.line);out.snapGames=sp.length;
    const yr=Number(String(r.eventId).slice(0,4));out.snapPriorSeasonOnly=Number.isFinite(yr)&&sp.every(x=>Number.isFinite(x.snaps.season)&&x.snaps.season<yr);}}}
 const share=workloadShare(r,h,idx);
 if(share){out.workloadShare=sides(share.mu,season.var*(share.mu/Math.max(season.mean,1e-6)||1),r.line);out.shareGames=share.games;
  out.workloadShareOpponent=sides(share.mu*o.factor,season.var*(share.mu*o.factor/Math.max(season.mean,1e-6)||1),r.line);}
 const wk=h.filter(x=>x.workload&&finite(x.workload.value)&&x.workload.value>0);
 if(wk.length>=5){
  out.workloadRows=wk.length;
  const rate=weightedMoments(wk.map(x=>x.value/x.workload.value),decay(wk.length)).mean;
  const load=weightedMoments(wk.slice(0,5).map(x=>x.workload.value),Array(Math.min(5,wk.length)).fill(1)).mean;
  const mu=rate*load;
  out.workloadAdjusted=sides(mu,season.var*(mu/Math.max(season.mean,1e-6)||1),r.line);
 }
 return out;
}
// --- metrics --------------------------------------------------------------------------------------------------
function metrics(pairs){
 const n=pairs.length;if(!n)return {n:0};
 let hit=0,brier=0,ll=0;
 const bins=[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]];
 for(const {p,y} of pairs){
  const q=clamp(p);hit+=(q>0.5)===(y===1)?1:0;brier+=(q-y)**2;ll-=y*Math.log(q)+(1-y)*Math.log(1-q);
  const c=Math.max(q,1-q),b=c<0.55?0:c<0.6?1:c<0.65?2:c<0.7?3:4,yc=(q>=0.5?y:1-y);
  bins[b][0]++;bins[b][1]+=c;bins[b][2]+=yc;
 }
 const calibration=bins.map((b,i)=>({bin:["0.50-0.55","0.55-0.60","0.60-0.65","0.65-0.70","0.70+"][i],n:b[0],
  meanConfidence:b[0]?b[1]/b[0]:null,observed:b[0]?b[2]/b[0]:null}));
 const ece=calibration.reduce((s,b)=>s+(b.n?b.n*Math.abs(b.meanConfidence-b.observed):0),0)/n;
 const se=Math.sqrt((hit/n)*(1-hit/n)/n);
 return {n,hitRate:hit/n,hitRate95:[Math.max(0,hit/n-1.96*se),Math.min(1,hit/n+1.96*se)],brier:brier/n,logLoss:ll/n,ece,calibration};
}
// Seeded paired bootstrap over slates (clusters) of the Brier difference challenger minus champion.
function pairedBootstrap(rows,model,seed=20261206,reps=1000){
 const by=new Map();
 for(const r of rows){if(!finite(r.c[model])||!finite(r.c.champion))continue;const s=by.get(r.slate)??by.set(r.slate,[]).get(r.slate);
  s.push((clamp(r.c[model])-r.y)**2-(clamp(r.c.champion)-r.y)**2);}
 const slates=[...by.values()];if(slates.length<2)return null;
 let x=seed>>>0;const rnd=()=>{x^=x<<13;x>>>=0;x^=x>>>17;x^=x<<5;x>>>=0;return x/4294967296;};
 const total=a=>a.reduce((s,v)=>s+v,0),n=slates.reduce((s,a)=>s+a.length,0),point=total(slates.map(total))/n,draws=[];
 for(let i=0;i<reps;i++){let s=0,m=0;for(let j=0;j<slates.length;j++){const a=slates[Math.floor(rnd()*slates.length)];s+=total(a);m+=a.length;}draws.push(s/m);}
 draws.sort((a,b)=>a-b);
 return {slates:slates.length,rows:n,brierDifference:point,ci95:[draws[Math.floor(0.025*reps)],draws[Math.floor(0.975*reps)]]};
}
// Pregame shadow probabilities frozen with each forecast by production context models (prospective evidence).
const FROZEN_SHADOWS=["positionShadow","teamMatchupShadow","weatherShadow","rushEfficiencyShadow","shotZoneShadow"];
const MODELS=["champion","fullContext","fullContextDistribution","fullContextDistributionRaw","fullContextAnchored","historicalFrequency","alwaysHigher","alwaysLower","distribution","recentForm","matchupAdjusted","matchupAdjustedRawCodes","workloadAdjusted","workloadShare","workloadShareOpponent","championShrunk","distributionShrunk","championSampleShrunk","championMarketCalibrated","championBiasCorrected","championDirectional","coinFlip","recentFormShrunk","matchupAdjustedShrunk","workloadAdjustedShrunk","workloadShareShrunk","workloadShareOpponentShrunk","historicalFrequencyShrunk","selectedPerMarket","specialTeamsExposure","specialTeamsExposureShrunk","snapShareFTN","snapShareFTNShrunk","restAdjusted","restAdjustedShrunk",...FROZEN_SHADOWS,...FROZEN_SHADOWS.map(x=>x+"Shrunk")];
// Feature challengers that get a training-fitted shrunk variant, so a feature is never judged by raw overconfidence alone.
const SHRINK_BASES=[...FROZEN_SHADOWS,"specialTeamsExposure","snapShareFTN","restAdjusted","recentForm","matchupAdjusted","workloadAdjusted","workloadShare","workloadShareOpponent","historicalFrequency"];
// Candidates for per-market selection (chosen on training rows only).
const SELECTABLE=[...FROZEN_SHADOWS.map(x=>x+"Shrunk"),"specialTeamsExposureShrunk","restAdjustedShrunk","coinFlip","championShrunk","distributionShrunk","recentFormShrunk","matchupAdjustedShrunk","workloadAdjustedShrunk","workloadShareShrunk","workloadShareOpponentShrunk","historicalFrequencyShrunk","championDirectional"];
function fitShrink(rows,model){
 // With no training rows there is nothing to fit: report lambda null so no shrunk variant is produced.
 let best={lambda:null,brier:Infinity,n:0};
 for(let l=0;l<=1.0001;l+=0.05){
  let s=0,n=0;for(const r of rows){const p=r.c[model];if(!finite(p))continue;s+=(clamp(0.5+l*(p-0.5))-r.y)**2;n++;}
  if(n&&s/n<best.brier-1e-12)best={lambda:Math.round(l*100)/100,brier:s/n,n};
 }
 return best;
}
function evaluate(grades,finals,{generatedAt,holdoutShare=0.4,minHoldoutRows=300,minHoldoutSlates=10,cutSlate=null,reserve=null}={}){
 const kept=new Map();
 for(const r of grades){
  if(!r||!["higher","lower"].includes(r.outcome)||typeof r.asOf!=="string"||!(dt(r.asOf)<dt(r.startAt))||!finite(r.line)||r.tier!=="standard")continue;
  const k=dedupeKey(r),old=kept.get(k);if(!old||dt(r.asOf)<dt(old.asOf))kept.set(k,r);
 }
 const idx=indexHistory(finals);
 const rows=[...kept.values()].map(r=>({sport:r.sport,market:r.market,platform:r.platform,slate:slateOf(r.asOf),t:dt(r.asOf),y:r.outcome==="higher"?1:0,
  g:r,c:{...challengers(r,idx),...Object.fromEntries(FROZEN_SHADOWS.map(k=>[k,normHigher(r[k]?.probability)]).filter(([,v])=>finite(v))),alwaysHigher:0.75,alwaysLower:0.25}})).filter(r=>finite(r.c.champion)).sort((a,b)=>a.t-b.t);
 const slates=[...new Set(rows.map(r=>r.slate))].sort();
 // A fixed cut (prospective reserve) overrides the rolling share; the rolling holdout has been inspected and is development evidence.
 const cut=cutSlate??slates[Math.max(1,Math.floor(slates.length*(1-holdoutShare)))]??null;
 const train=rows.filter(r=>cut!==null&&r.slate<cut),holdout=rows.filter(r=>cut!==null&&r.slate>=cut);
 // Hyperparameters fitted per sport on training slates only.
 const fitted={};
 for(const sport of [...new Set(rows.map(r=>r.sport))]){
  const tr=train.filter(r=>r.sport===sport);
  fitted[sport]={champion:fitShrink(tr,"champion"),distribution:fitShrink(tr,"distribution")};
 }
 const logit=p=>Math.log(clamp(p)/(1-clamp(p))),sig=x=>1/(1+Math.exp(-x));
 for(const sport of Object.keys(fitted)){
  const tr=train.filter(r=>r.sport===sport);
  // Sample-size shrink: lambda = n/(n+k), k fitted on training rows.
  let best={k:0,brier:Infinity};
  for(const k of [0,2,5,10,20,40,80,160,1e9]){let b=0,n=0;for(const r of tr){const l=r.c.priorGames/(r.c.priorGames+k);b+=(clamp(0.5+l*(r.c.champion-0.5))-r.y)**2;n++;}
   if(n&&b/n<best.brier-1e-12)best={k,brier:b/n,n};}
  fitted[sport].sampleSizeK=best;
  // Market-specific shrink where the market has at least 30 training rows; otherwise the sport value.
  fitted[sport].market={};
  for(const m of new Set(tr.map(r=>r.market))){const mt=tr.filter(r=>r.market===m);if(mt.length>=30)fitted[sport].market[m]=fitShrink(mt,"champion");}
  // Directional bias: logit intercept fitted on training rows (grid), applied to the champion.
  let bb={b:0,brier:Infinity};
  for(let b=-1;b<=1.0001;b+=0.05){let e=0,n=0;for(const r of tr){e+=(clamp(sig(logit(r.c.champion)+b))-r.y)**2;n++;}if(n&&e/n<bb.brier-1e-12)bb={b:Math.round(b*100)/100,brier:e/n,n};}
  fitted[sport].bias=bb;
 }
 for(const sport of Object.keys(fitted)){
  const tr=train.filter(r=>r.sport===sport);
  for(const b of SHRINK_BASES)fitted[sport][b]=fitShrink(tr,b);
  // Separate shrink for rows where the champion leans Higher and where it leans Lower.
  fitted[sport].directional={higher:fitShrink(tr.filter(r=>r.c.champion>=0.5),"champion"),lower:fitShrink(tr.filter(r=>r.c.champion<0.5),"champion")};
 }
 for(const r of rows){
  const f=fitted[r.sport];
  r.c.coinFlip=0.5;
  for(const b of SHRINK_BASES)if(finite(r.c[b])&&finite(f[b].lambda))r.c[b+"Shrunk"]=0.5+f[b].lambda*(r.c[b]-0.5);
  const dl=(r.c.champion>=0.5?f.directional.higher:f.directional.lower).lambda;r.c.championDirectional=0.5+(Number.isFinite(dl)?dl:1)*(r.c.champion-0.5);
  r.c.championSampleShrunk=0.5+(r.c.priorGames/(r.c.priorGames+f.sampleSizeK.k))*(r.c.champion-0.5);
  r.c.championMarketCalibrated=0.5+(f.market[r.market]?.lambda??f.champion.lambda??1)*(r.c.champion-0.5);
  r.c.championBiasCorrected=sig(logit(r.c.champion)+f.bias.b);
  r.c.championShrunk=0.5+(f.champion.lambda??1)*(r.c.champion-0.5);
  if(finite(r.c.distribution))r.c.distributionShrunk=0.5+(f.distribution.lambda??1)*(r.c.distribution-0.5);
 }
 // Per-market feature selection on training rows: lowest training Brier among SELECTABLE with full coverage,
 // falling back to the sport-level choice when a market has fewer than 30 training rows. Holdout never informs the choice.
 const pickBest=set=>{let best={model:"coinFlip",brier:Infinity,n:0};
  for(const m of SELECTABLE){const v=set.filter(r=>finite(r.c[m]));if(v.length!==set.length||!v.length)continue;
   const b=v.reduce((s,r)=>s+(clamp(r.c[m])-r.y)**2,0)/v.length;if(b<best.brier-1e-12)best={model:m,brier:b,n:v.length};}
  return best;};
 const selection={};
 for(const sport of Object.keys(fitted)){
  const tr=train.filter(r=>r.sport===sport);selection[sport]={sport:pickBest(tr),markets:{}};
  for(const m of new Set(tr.map(r=>r.market))){const mt=tr.filter(r=>r.market===m);if(mt.length>=30)selection[sport].markets[m]=pickBest(mt);}
 }
 for(const r of rows){const sel=selection[r.sport]?.markets[r.market]??selection[r.sport]?.sport;r.c.selectedPerMarket=finite(r.c[sel?.model])?r.c[sel.model]:0.5;}
 // Integrated full-context model: all components combined with jointly learned weights (training slates only).
 const fullContext=require("./full-context-model.cjs").applyFullContext(rows,train,holdout);
 // Full-context predictive distribution learned from historical player-games before the cut; scores holdout only.
 const fullContextDistribution=require("./full-context-distribution.cjs").applyDistribution(rows,holdout,finals,idx,{cutMs:cut?dt(cut+"T08:00:00Z"):NaN,sides,opponentFactor,calibrationRows:train,calibrationCutMs:slates.length?dt(slates[0]+"T08:00:00Z"):NaN});
 // Ablation: holdout Brier change from adding each feature to the shrunk distribution base (negative means the feature helped).
 const brierOf=(set,m)=>{const v=set.filter(r=>finite(r.c[m])&&finite(r.c.distributionShrunk));return v.length?{n:v.length,delta:v.reduce((s,r)=>s+(clamp(r.c[m])-r.y)**2-(clamp(r.c.distributionShrunk)-r.y)**2,0)/v.length}:null;};
 const ablation={};
 for(const sport of Object.keys(fitted)){const h=holdout.filter(r=>r.sport===sport);
  ablation[sport]=Object.fromEntries(["recentFormShrunk","matchupAdjustedShrunk","workloadAdjustedShrunk","workloadShareShrunk","workloadShareOpponentShrunk","specialTeamsExposureShrunk","snapShareFTNShrunk","restAdjustedShrunk",...FROZEN_SHADOWS.map(x=>x+"Shrunk")].map(m=>[m,brierOf(h,m)]));}
 const report=(set,{bootstrap=false}={})=>Object.fromEntries(MODELS.map(m=>{
  const pairs=set.filter(r=>finite(r.c[m])).map(r=>({p:r.c[m],y:r.y}));
  const out=metrics(pairs);
  if(m==="alwaysHigher"||m==="alwaysLower"){delete out.brier;delete out.logLoss;delete out.ece;delete out.calibration;}
  if(bootstrap&&!["champion","alwaysHigher","alwaysLower"].includes(m))out.vsChampion=pairedBootstrap(set,m);
  return [m,out];
 }));
 const groups=(set,key)=>{const g=new Map();for(const r of set){const k=key(r);(g.get(k)??g.set(k,[]).get(k)).push(r);}return g;};
 const gate=(set,m)=>{const b=pairedBootstrap(set,m);return !!b&&b.slates>=minHoldoutSlates&&set.length>=minHoldoutRows&&b.ci95[1]<0;};
 const holdoutBySport=Object.fromEntries([...groups(holdout,r=>r.sport)].map(([k,s])=>[k,{rows:s.length,models:report(s,{bootstrap:true}),
  supportedOverChampion:MODELS.filter(m=>!["champion","alwaysHigher","alwaysLower"].includes(m)&&gate(s,m))}]));
 const reserveReport=reserve&&!cutSlate?prospectiveReserve(grades,finals,{generatedAt,minHoldoutRows,minHoldoutSlates,reserve}):undefined;
 return {kind:KIND,generatedAt,paidRequests:0,prospectiveReserve:reserveReport,modelApproved:false,originalPlatformVerified:false,promotionEligible:false,researchOnly:true,
  method:{leakage:"each challenger uses only official finals whose availability clock precedes the forecast freeze clock and never the forecast's own event",
   split:cutSlate?"fixed prospective cut: slates before it fit everything; slates on or after it were unseen when the model revision was frozen":"rolling cut: slates before it fit shrinkage; this holdout has been inspected during development, so it is development evidence, not an untouched test",halfLifeGames:HALF_LIFE,
   distribution:"negative binomial (Poisson when not overdispersed) for means up to 15, normal with continuity correction above",
   matchup:"opponent allowance over prior 120 days, shrunk with 40 pseudo-rows, bounded 0.67 to 1.5",
   workload:"weighted per-unit rate times the last-5 workload average (targets, carries, attempts, minutes or ice time)",
   gate:"holdout rows at least "+minHoldoutRows+", at least "+minHoldoutSlates+" holdout slates, and slate-clustered bootstrap 95% CI of the Brier difference entirely below zero; meeting it only qualifies prospective shadow testing, never promotion",
   alwaysBaselines:"hit rate only; their fixed probabilities are not scored"},
  holdoutSlates:new Set(holdout.map(r=>r.slate)).size,gateSampleSufficient:new Set(holdout.map(r=>r.slate)).size>=minHoldoutSlates&&holdout.length>=minHoldoutRows,
  rows:{decided:rows.length,train:train.length,holdout:holdout.length,slates:slates.length,holdoutFrom:cut},
  fitted,
  full:report(rows),
  holdout:report(holdout,{bootstrap:true}),
  holdoutBySport,
  selection,ablation,fullContext,fullContextDistribution,
  holdoutByMarket:Object.fromEntries([...groups(holdout,r=>r.sport+"|"+r.market)].filter(([,s])=>s.length>=30).map(([k,s])=>[k,{rows:s.length,models:report(s)}])),
  opponentJoin:(()=>{const acc={};for(const mode of ["raw","canonical"]){const by={};for(const r of rows){const s=(by[r.sport]??={});const k=r.c.opponentJoin[mode];s[k]=(s[k]??0)+1;}
    acc[mode]={total:rows.filter(r=>r.c.opponentJoin[mode]==="matched").length,bySportReason:by};}
   const codes={};for(const r of rows)if(r.c.opponentJoin.canonical==="opponent_code_unresolved"){const s=(codes[r.sport]??={});s[r.c.opponentJoin.code]=(s[r.c.opponentJoin.code]??0)+1;}
   acc.unresolvedCodes=codes;return acc;})(),
  coverage:{withDistribution:rows.filter(r=>finite(r.c.distribution)).length,withWorkload:rows.filter(r=>finite(r.c.workloadAdjusted)).length,
   withOpponentHistory:rows.filter(r=>r.c.opponentRows>0).length,withWorkloadShare:rows.filter(r=>finite(r.c.workloadShare)).length,withSpecialTeams:rows.filter(r=>finite(r.c.specialTeamsExposure)).length,withRest:Object.fromEntries(["back_to_back","rested","short_week","normal","long_rest"].map(c=>[c,rows.filter(r=>r.c.restCategory===c).length])),withSnapShareFTN:rows.filter(r=>finite(r.c.snapShareFTN)).length,withSnapPriorSeasonOnly:rows.filter(r=>finite(r.c.snapShareFTN)&&r.c.snapPriorSeasonOnly===true).length,frozenShadows:Object.fromEntries(FROZEN_SHADOWS.map(k=>[k,rows.filter(r=>finite(r.c[k])).length])),opponentMatchedCanonical:rows.filter(r=>r.c.opponentJoin.canonical==="matched").length,opponentMatchedRaw:rows.filter(r=>r.c.opponentJoin.raw==="matched").length}};
}
// Prospective reserve: slates on or after reserve.opensFrom were never inspected and are scored only by the model revision
// frozen when the reserve opened. A changed model revision demotes the reserve to development evidence; a new reserve must open later.
const RESERVE_MODELS=["champion","fullContextDistribution","fullContextDistributionRaw","fullContextAnchored","historicalFrequency"];
function prospectiveReserve(grades,finals,{generatedAt,minHoldoutRows,minHoldoutSlates,reserve}){
 const {opensFrom,frozenModelRevision,currentModelRevision}=reserve;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(opensFrom??""))return {status:"not_configured"};
 const intact=!!frozenModelRevision&&frozenModelRevision===currentModelRevision;
 const e=evaluate(grades,finals,{generatedAt,minHoldoutRows,minHoldoutSlates,cutSlate:opensFrom});
 const pick=o=>Object.fromEntries(RESERVE_MODELS.filter(m=>o?.[m]).map(m=>[m,o[m]]));
 return {opensFrom,frozenModelRevision:frozenModelRevision??null,currentModelRevision:currentModelRevision??null,
  status:!intact?"model_changed_after_reserve_opened_development_evidence_only":e.rows.holdout?"collecting_untouched_slates":"awaiting_first_graded_reserve_slate",
  untouched:intact,rows:e.rows,holdoutSlates:e.holdoutSlates,gateSampleSufficient:e.gateSampleSufficient,
  holdout:pick(e.holdout),calibration:e.fullContextDistribution?.calibration??null,anchoring:e.fullContextDistribution?.anchoring??null,
  rule:"no parameter, feature or model change may be evaluated on these slates; changing the model opens a new reserve on later slates"};
}
function validatePublic(x,at){
 const t=Date.parse(x?.generatedAt);
 if(x?.kind!==KIND||x.paidRequests!==0||x.modelApproved!==false||x.promotionEligible!==false||x.originalPlatformVerified!==false||
  !Number.isFinite(t)||t>at||!x.rows||!x.holdout||/offerId|playerId|eventId|providerPlayer/.test(JSON.stringify(x))||
  // FTN participation (CC BY-SA 4.0) results stay in the separate restricted research lane.
  (x.coverage?.withSnapShareFTN??0)!==0||(x.holdout?.snapShareFTN?.n??0)!==0)throw Error("challenger evaluation contract");
 return {t};
}
module.exports={restCategory,KIND,evaluate,validatePublic,sides,challengers,indexHistory,metrics,pairedBootstrap,fitShrink,slateOf,opponentFactor};
