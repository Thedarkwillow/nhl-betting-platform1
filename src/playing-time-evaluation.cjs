"use strict";
// Chronological evaluation of playing-time / workload projections (NBA minutes, NHL ice time, NFL opportunities).
// Pure and offline: no I/O, no provider access. Every prediction for a row uses ONLY the same player's rows with a
// strictly earlier start clock, so no future game, holdout outcome or later revision can reach a forecast.
//
//   split      : distinct game dates are cut chronologically into train / validation / untouched holdout
//   selection  : the candidate is chosen on train+validation MAE only; the holdout is scored once, never used to pick
//   baselines  : long-window averages are the pre-registered baselines; recent windows must beat them on the holdout
//   metrics    : MAE, RMSE, bias (mean projection - actual; positive = over-projection), n rows, n players
//   gating     : below the sample floors the result is "insufficient_data" with reasons and NO accuracy claim
const mean=xs=>xs.reduce((s,x)=>s+x,0)/xs.length;
const r4=x=>Number.isFinite(x)?Number(x.toFixed(4)):null;
const day=t=>new Date(t).toISOString().slice(0,10);

const DEFAULTS=Object.freeze({
 minHistory:5,                       // prior appearances required before a row is scored (cold starts are counted, not scored)
 split:{train:.6,validation:.2},     // remainder is the untouched holdout
 gates:{minDevelopmentRows:500,minHoldoutRows:300,minHoldoutPlayers:40,minHoldoutDates:10},
 changeThreshold:.15,                // |L5 - L20| / L20 at or above this marks a recent workload change (prior-only feature)
 baseline:"L20",
 bootstrap:{resamples:1000,seed:20261205},
 minPriorMean:0,                     // optional causal population filter on prior mean workload
 maxAgeDays:null                     // optional: ignore prior appearances older than this (guards against offseason/stale windows)
});

const last=(xs,n)=>xs.slice(-n);
const CANDIDATES=Object.freeze({
 L3:p=>mean(last(p,3)),
 L5:p=>mean(last(p,5)),
 L10:p=>mean(last(p,10)),
 L20:p=>mean(last(p,20)),
 ALL:p=>mean(p),
 // Incumbent already used in src/nhl-usage-backtest.cjs for expected ice time.
 INCUMBENT_L10_L5:p=>.65*mean(last(p,10))+.35*mean(last(p,5)),
 BLEND25:p=>.25*mean(last(p,5))+.75*mean(last(p,20)),
 BLEND50:p=>.5*mean(last(p,5))+.5*mean(last(p,20)),
 BLEND75:p=>.75*mean(last(p,5))+.25*mean(last(p,20))
});

function prng(seed){let a=seed>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}

function clean(rows){
 const seen=new Map(),excluded={invalid:0,conflictingDuplicate:0,exactDuplicate:0};
 for(const r of rows||[]){
  const t=Date.parse(r?.startAt);
  if(!r||typeof r.playerId!=="string"&&typeof r.playerId!=="number"||r.eventId==null||!Number.isFinite(t)||!Number.isFinite(r.value)||r.value<0){excluded.invalid++;continue;}
  const key=r.playerId+"|"+r.eventId,old=seen.get(key);
  if(old){if(old.value===r.value&&old.t===t)excluded.exactDuplicate++;else{excluded.conflictingDuplicate++;old.bad=true;}continue;}
  seen.set(key,{playerId:String(r.playerId),eventId:String(r.eventId),t,value:Number(r.value)});
 }
 const out=[...seen.values()].filter(x=>!x.bad);
 out.sort((a,b)=>a.t-b.t||(a.eventId<b.eventId?-1:a.eventId>b.eventId?1:0)||(a.playerId<b.playerId?-1:1));
 return {rows:out,excluded};
}

// Features for each row come from strictly earlier rows of the same player (earlier start clock, not merely earlier index).
function build(rows,opts){
 const byPlayer=new Map(),scored=[],cold={insufficientHistory:0,belowPopulationFloor:0};
 const maxAge=opts.maxAgeDays==null?null:opts.maxAgeDays*86400000;
 let i=0;
 while(i<rows.length){
  let j=i;while(j<rows.length&&rows[j].t===rows[i].t)j++;       // same-clock rows can never inform each other
  const batch=rows.slice(i,j),add=[];
  for(const r of batch){
   const all=byPlayer.get(r.playerId)||[],kept=maxAge==null?all:all.filter(e=>r.t-e.t<=maxAge),prior=kept.map(e=>e.v);
   if(prior.length<opts.minHistory){cold.insufficientHistory++;}
   else if(mean(prior)<opts.minPriorMean){cold.belowPopulationFloor++;}
   else{
    const l5=mean(last(prior,5)),l20=mean(last(prior,20)),w20=last(kept,20),w5=last(kept,5);
    const preds={};for(const [k,f] of Object.entries(CANDIDATES))preds[k]=f(prior);
    scored.push({...r,date:day(r.t),preds,priorN:prior.length,changing:l20>0&&Math.abs(l5-l20)/l20>=opts.changeThreshold,
     gapDays:(r.t-kept[kept.length-1].t)/86400000,span20Days:(r.t-w20[0].t)/86400000,span5Days:(r.t-w5[0].t)/86400000});
   }
   add.push(r);
  }
  for(const r of add){if(!byPlayer.has(r.playerId))byPlayer.set(r.playerId,[]);byPlayer.get(r.playerId).push({t:r.t,v:r.value});}
  i=j;
 }
 return {scored,cold};
}

const quant=(xs,q)=>{if(!xs.length)return null;const a=[...xs].sort((x,y)=>x-y);return r4(a[Math.min(a.length-1,Math.floor(q*a.length))]);};
// How the archived appearances are actually spaced. Windows are over recorded appearances, not consecutive team games.
const sampling=rows=>({rows:rows.length,medianDaysSincePreviousAppearance:quant(rows.map(r=>r.gapDays),.5),p90DaysSincePreviousAppearance:quant(rows.map(r=>r.gapDays),.9),
 medianSpanOfL5Days:quant(rows.map(r=>r.span5Days),.5),medianSpanOfL20Days:quant(rows.map(r=>r.span20Days),.5),
 shareL20SpanOver120Days:rows.length?r4(rows.filter(r=>r.span20Days>120).length/rows.length):null});

const metrics=(rows,key)=>{
 if(!rows.length)return {n:0,players:0,mae:null,rmse:null,bias:null};
 const e=rows.map(r=>r.preds[key]-r.value);
 return {n:rows.length,players:new Set(rows.map(r=>r.playerId)).size,mae:r4(mean(e.map(Math.abs))),rmse:r4(Math.sqrt(mean(e.map(x=>x*x)))),bias:r4(mean(e))};
};

// Paired MAE difference (candidate - baseline), clustered by player; negative favours the candidate.
function pairedDelta(rows,cand,base,{resamples,seed,alpha=.05}){
 const by=new Map();for(const r of rows){const d=Math.abs(r.preds[cand]-r.value)-Math.abs(r.preds[base]-r.value);const a=by.get(r.playerId)||[0,0];a[0]+=d;a[1]++;by.set(r.playerId,a);}
 const cl=[...by.values()];if(cl.length<2)return null;
 const tot=cl.reduce((s,a)=>[s[0]+a[0],s[1]+a[1]],[0,0]),est=tot[0]/tot[1],rnd=prng(seed),draws=[];
 for(let b=0;b<resamples;b++){let s=0,n=0;for(let k=0;k<cl.length;k++){const c=cl[Math.floor(rnd()*cl.length)];s+=c[0];n+=c[1];}draws.push(s/n);}
 draws.sort((a,b)=>a-b);
 return {meanMaeDifference:r4(est),ci95:[r4(draws[Math.floor(alpha/2*resamples)]),r4(draws[Math.min(resamples-1,Math.floor((1-alpha/2)*resamples))])],alpha,players:cl.length,rows:tot[1],clusteredBy:"player"};
}

function evaluate(inputRows,options={}){
 const opts={...DEFAULTS,...options,gates:{...DEFAULTS.gates,...(options.gates||{})},split:{...DEFAULTS.split,...(options.split||{})},bootstrap:{...DEFAULTS.bootstrap,...(options.bootstrap||{})}};
 if(!(opts.split.train>0&&opts.split.validation>0&&opts.split.train+opts.split.validation<1))throw Error("invalid split");
 if(!(opts.baseline in CANDIDATES))throw Error("unknown baseline");
 const {rows,excluded}=clean(inputRows),{scored,cold}=build(rows,opts);
 const dates=[...new Set(scored.map(r=>r.date))].sort(),D=dates.length;
 const trainEnd=dates[Math.max(0,Math.floor(D*opts.split.train)-1)],valEnd=dates[Math.max(0,Math.floor(D*(opts.split.train+opts.split.validation))-1)];
 const part=r=>r.date<=trainEnd?"train":r.date<=valEnd?"validation":"holdout";
 const sets={train:[],validation:[],holdout:[]};for(const r of scored)sets[part(r)].push(r);
 const dev=[...sets.train,...sets.validation];
 const base={status:null,reasons:[],inputRows:(inputRows||[]).length,usableRows:rows.length,excluded,coldStart:cold,scoredRows:scored.length,
  split:{trainThroughDate:trainEnd??null,validationThroughDate:valEnd??null,holdoutFromDate:valEnd?dates[dates.indexOf(valEnd)+1]??null:null,distinctDates:D,
   rows:{train:sets.train.length,validation:sets.validation.length,holdout:sets.holdout.length}},
  definitions:{maxAgeDays:opts.maxAgeDays,bias:"mean(projection - actual); positive means over-projection",features:"same-player rows with a strictly earlier start clock",baseline:opts.baseline,minHistory:opts.minHistory}};
 const g=opts.gates,holdPlayers=new Set(sets.holdout.map(r=>r.playerId)).size,holdDates=new Set(sets.holdout.map(r=>r.date)).size;
 if(dev.length<g.minDevelopmentRows)base.reasons.push("development rows "+dev.length+" < "+g.minDevelopmentRows);
 if(sets.holdout.length<g.minHoldoutRows)base.reasons.push("holdout rows "+sets.holdout.length+" < "+g.minHoldoutRows);
 if(holdPlayers<g.minHoldoutPlayers)base.reasons.push("holdout players "+holdPlayers+" < "+g.minHoldoutPlayers);
 if(holdDates<g.minHoldoutDates)base.reasons.push("holdout dates "+holdDates+" < "+g.minHoldoutDates);
 if(base.reasons.length)return {...base,status:"insufficient_data",candidates:null,selected:null,holdout:null,claim:"none: sample floors not met; no accuracy is reported"};
 const keys=Object.keys(CANDIDATES),devMetrics={},selection=keys.map(k=>[k,metrics(dev,k).mae]).sort((a,b)=>a[1]-b[1]||(a[0]<b[0]?-1:1));
 for(const k of keys)devMetrics[k]={train:metrics(sets.train,k),validation:metrics(sets.validation,k),development:metrics(dev,k)};
 const selected=selection[0][0],hold=sets.holdout,holdMetrics={};
 for(const k of keys)holdMetrics[k]={all:metrics(hold,k),stable:metrics(hold.filter(r=>!r.changing),k),recentChange:metrics(hold.filter(r=>r.changing),k)};
 const vsBaseline={};for(const k of keys)if(k!==opts.baseline)vsBaseline[k]=pairedDelta(hold,k,opts.baseline,opts.bootstrap);
 const recent=pairedDelta(hold,"L5",opts.baseline,opts.bootstrap);
 const ci=vsBaseline[selected]?.ci95;
 return {...base,status:"evaluated",candidates:{development:devMetrics,holdout:holdMetrics},selected:{candidate:selected,chosenOn:"train+validation MAE only",developmentMae:selection[0][1]},
  holdout:{rows:hold.length,players:holdPlayers,dates:holdDates,changingShare:r4(hold.filter(r=>r.changing).length/hold.length),sampling:sampling(hold)},maxAgeDays:opts.maxAgeDays,
  pairedVsBaseline:vsBaseline,recentVsLongBaseline:{recent:"L5",baseline:opts.baseline,...recent},
  verdict:selected===opts.baseline?"selected candidate is the baseline; no recent-window improvement demonstrated"
   :ci&&ci[1]<0?"selected candidate beats the baseline on the untouched holdout (95% player-clustered CI excludes zero)"
   :"selected candidate is not distinguishable from the baseline on the holdout (95% CI includes zero)",
  claim:"retrospective chronological evaluation only; not a prospective result"};
}

module.exports={evaluate,clean,build,metrics,pairedDelta,CANDIDATES,DEFAULTS};
