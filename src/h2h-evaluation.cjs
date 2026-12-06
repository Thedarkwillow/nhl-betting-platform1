"use strict";
// Chronological head-to-head (player vs this opponent) evaluation against a player-history baseline.
// Candidate = baseline + w*(mean of prior meetings - baseline), w = n/(n+k) (sample-size shrinkage; k chosen on development data only).
// Only strictly earlier clocks inform a row. Scored on rows with at least one prior meeting; coverage is reported.
const {pairedDelta}=require("./playing-time-evaluation.cjs");
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length,r4=x=>Math.round(x*1e4)/1e4,day=t=>new Date(t).toISOString().slice(0,10);
const DEFAULTS=Object.freeze({minHistory:5,baselineWindow:10,shrinkK:[1,2,4,8,16],split:{train:.6,validation:.2},
 gates:{minDevelopmentRows:300,minHoldoutRows:200,minHoldoutPlayers:40,minHoldoutDates:8},bootstrap:{resamples:1000,seed:20261206},familySize:1});
function build(rows,spec,opts){
 const sorted=rows.filter(r=>spec.positions.includes(r.position)&&Number.isFinite(r.stats?.[spec.stat])&&Number.isFinite(Date.parse(r.startAt)))
  .map(r=>({...r,t:Date.parse(r.startAt),value:r.stats[spec.stat]})).sort((a,b)=>a.t-b.t||(a.gameId<b.gameId?-1:1)||(a.playerId<b.playerId?-1:1));
 const hist=new Map(),vs=new Map(),scored=[];let i=0,eligible=0;
 while(i<sorted.length){let j=i;while(j<sorted.length&&sorted[j].t===sorted[i].t)j++;const batch=sorted.slice(i,j);
  for(const r of batch){const h=hist.get(r.playerId)||[];if(h.length<opts.minHistory)continue;const base=mean(h.slice(-opts.baselineWindow));if(base<spec.floor)continue;eligible++;
   const m=vs.get(r.playerId+"|"+r.opponent)||[];if(!m.length)continue;const hm=mean(m),preds={BASE:base};
   for(const k of opts.shrinkK)preds["H2H_"+k]=base+m.length/(m.length+k)*(hm-base);
   scored.push({playerId:r.playerId,date:day(r.t),t:r.t,value:r.value,preds,meetings:m.length});}
  for(const r of batch){(hist.get(r.playerId)||hist.set(r.playerId,[]).get(r.playerId)).push(r.value);const k=r.playerId+"|"+r.opponent;(vs.get(k)||vs.set(k,[]).get(k)).push(r.value);}
  i=j;}
 return {scored,eligible};
}
const score=(rows,k)=>{const n=rows.length;let a=0,q=0,b=0;for(const r of rows){const e=r.preds[k]-r.value;a+=Math.abs(e);q+=e*e;b+=e;}return {n,mae:r4(a/n),rmse:r4(Math.sqrt(q/n)),bias:r4(b/n)};};
function evaluateH2H(rows,market,spec,options={}){
 const opts={...DEFAULTS,...options,split:{...DEFAULTS.split,...options.split},gates:{...DEFAULTS.gates,...options.gates},bootstrap:{...DEFAULTS.bootstrap,...options.bootstrap}};
 const {scored,eligible}=build(rows,spec,opts),dates=[...new Set(scored.map(r=>r.date))].sort();
 const a=dates[Math.floor(dates.length*opts.split.train)],b=dates[Math.floor(dates.length*(opts.split.train+opts.split.validation))];
 const dev=scored.filter(r=>r.date<b),hold=scored.filter(r=>r.date>=b),hp=new Set(hold.map(r=>r.playerId)).size,hd=new Set(hold.map(r=>r.date)).size,reasons=[];
 if(dev.length<opts.gates.minDevelopmentRows)reasons.push("development rows "+dev.length+" < "+opts.gates.minDevelopmentRows);
 if(hold.length<opts.gates.minHoldoutRows)reasons.push("holdout rows "+hold.length+" < "+opts.gates.minHoldoutRows);
 if(hp<opts.gates.minHoldoutPlayers)reasons.push("holdout players "+hp+" < "+opts.gates.minHoldoutPlayers);
 if(hd<opts.gates.minHoldoutDates)reasons.push("holdout dates "+hd+" < "+opts.gates.minHoldoutDates);
 const base={market,eligibleRows:eligible,scoredRowsWithPriorMeeting:scored.length,coverageOfEligible:eligible?r4(scored.length/eligible):null};
 if(reasons.length)return {...base,status:"insufficient_data",reasons,claim:"none: sample floors not met; no accuracy is reported"};
 const keys=opts.shrinkK.map(k=>"H2H_"+k),dm=Object.fromEntries(keys.map(k=>[k,score(dev,k).mae])),sel=keys.reduce((m,k)=>dm[k]<dm[m]?k:m,keys[0]);
 const vs=pairedDelta(hold,sel,"BASE",opts.bootstrap),adj=pairedDelta(hold,sel,"BASE",{...opts.bootstrap,alpha:.05/opts.familySize});
 const nominal=vs.ci95[1]<0,ok=adj.ci95[1]<0;
 return {...base,status:"evaluated",split:{developmentEnd:b,developmentRows:dev.length},selectedByDevelopmentMae:sel,developmentMae:dm,
  holdout:{rows:hold.length,players:hp,dates:hd,from:b,medianMeetings:hold.map(r=>r.meetings).sort((x,y)=>x-y)[Math.floor(hold.length/2)],baseline:score(hold,"BASE"),selected:score(hold,sel)},
  selectedMinusBaselineMae:vs,multiplicityAdjusted:{familySize:opts.familySize,ci:adj.ci95,excludesZero:adj.ci95[1]<0||adj.ci95[0]>0},
  verdict:nominal&&!ok?"nominal improvement does NOT survive the multiplicity adjustment; not a finding":nominal?"H2H adjustment beats the history-only baseline on the untouched holdout":vs.ci95[0]>0?"H2H adjustment is WORSE than the history-only baseline":"H2H adjustment is not distinguishable from the history-only baseline",
  claim:"retrospective chronological evidence only; no model promoted"};
}
module.exports={evaluateH2H,build,DEFAULTS};
