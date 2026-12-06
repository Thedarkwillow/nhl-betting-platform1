"use strict";
// Chronological evaluation of "defense versus position" adjustments against a player-history-only baseline.
// Leakage rules: a target row sees only player and defense information from games with a STRICTLY EARLIER start clock;
// rows sharing a clock never inform each other. Shrinkage strength is chosen on train+validation only; the holdout is scored once.
const {pairedDelta}=require("./playing-time-evaluation.cjs");
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length,r4=x=>Math.round(x*1e4)/1e4,day=t=>new Date(t).toISOString().slice(0,10);
const MARKETS=Object.freeze({
 rushing_yards:{stat:"rushing_yards",positions:["RB"],floor:15},
 carries:{stat:"carries",positions:["RB"],floor:4},
 receiving_yards:{stat:"receiving_yards",positions:["WR","TE","RB"],floor:15},
 receptions:{stat:"receptions",positions:["WR","TE","RB"],floor:1.5},
 targets:{stat:"targets",positions:["WR","TE","RB"],floor:2.5},
 passing_yards:{stat:"passing_yards",positions:["QB"],floor:100}
});
const DEFAULTS=Object.freeze({minHistory:5,baselineWindow:10,defenseWindow:17,minDefenseGames:3,clamp:[.7,1.3],shrinkK:[4,8,16,32],
 split:{train:.6,validation:.2},gates:{minDevelopmentRows:500,minHoldoutRows:300,minHoldoutPlayers:40,minHoldoutDates:10},bootstrap:{resamples:1000,seed:20261206},familySize:6,markets:null});
function build(rows,market,opts){
 const spec=(opts.markets||MARKETS)[market],ks=opts.shrinkK,sorted=rows.filter(r=>spec.positions.includes(r.position)&&Number.isFinite(r.stats?.[spec.stat])&&Number.isFinite(Date.parse(r.startAt)))
  .map(r=>({...r,t:Date.parse(r.startAt),value:r.stats[spec.stat]})).sort((a,b)=>a.t-b.t||(a.gameId<b.gameId?-1:a.gameId>b.gameId?1:a.playerId<b.playerId?-1:1));
 const hist=new Map(),allowed=new Map(),league=new Map(),scored=[];let i=0,cold=0,noDefense=0;
 const lg=pos=>league.get(pos)||[];
 while(i<sorted.length){let j=i;while(j<sorted.length&&sorted[j].t===sorted[i].t)j++;const batch=sorted.slice(i,j);
  for(const r of batch){const h=hist.get(r.playerId)||[];
   if(h.length<opts.minHistory)continue;const base=mean(h.slice(-opts.baselineWindow).map(e=>e.v));if(base<spec.floor){cold++;continue;}
   const dk=r.opponent+"|"+r.position,d=(allowed.get(dk)||[]).slice(-opts.defenseWindow),L=lg(r.position);
   const preds={BASE:base};
   if(d.length<opts.minDefenseGames||L.length<64){noDefense++;for(const k of ks)preds["DVP_"+k]=base;}
   else{const raw=mean(d.map(e=>e.total))/mean(L.map(e=>e.total));
    for(const k of ks){const f=Math.min(opts.clamp[1],Math.max(opts.clamp[0],1+d.length/(d.length+k)*(raw-1)));preds["DVP_"+k]=base*f;}
    preds.rawFactor=raw;}
   scored.push({playerId:r.playerId,position:r.position,date:day(r.t),t:r.t,value:r.value,preds,defenseGames:d.length,usedDefense:d.length>=opts.minDefenseGames&&L.length>=64});}
  // after scoring the whole clock batch, learn from it
  const gm=new Map();for(const r of batch){const e=hist.get(r.playerId)||[];e.push({t:r.t,v:r.value});hist.set(r.playerId,e);
   const key=r.gameId+"|"+r.opponent+"|"+r.position;const g=gm.get(key)||{opp:r.opponent,pos:r.position,total:0,t:r.t};g.total+=r.value;gm.set(key,g);}
  for(const g of gm.values()){const dk=g.opp+"|"+g.pos;if(!allowed.has(dk))allowed.set(dk,[]);allowed.get(dk).push({t:g.t,total:g.total});
   if(!league.has(g.pos))league.set(g.pos,[]);league.get(g.pos).push({t:g.t,total:g.total});}
  i=j;}
 return {scored,cold,noDefense,state:{allowed,league}};
}
// Defense factors as of now, using only completed games already in `rows` (same shrinkage rule as the evaluation).
function currentFactors(rows,market,options={}){
 const opts={...DEFAULTS,...options},{state}=build(rows,market,opts),out={};
 for(const [key,games] of state.allowed){const [team,position]=key.split("|"),d=games.slice(-opts.defenseWindow),L=state.league.get(position)||[];
  if(d.length<opts.minDefenseGames||L.length<64)continue;const raw=mean(d.map(e=>e.total))/mean(L.map(e=>e.total)),k=opts.currentK||32;
  const f=Math.min(opts.clamp[1],Math.max(opts.clamp[0],1+d.length/(d.length+k)*(raw-1)));
  (out[team]||(out[team]={}))[position]={factor:r4(f),rawRatio:r4(raw),games:d.length,shrinkK:k};}
 return out;
}
const score=(rows,k)=>{if(!rows.length)return null;let a=0,s=0,b=0;for(const r of rows){const e=r.preds[k]-r.value;a+=Math.abs(e);s+=e*e;b+=e;}const n=rows.length;return {n,mae:r4(a/n),rmse:r4(Math.sqrt(s/n)),bias:r4(b/n)};};
function evaluateMarket(rows,market,options={}){
 const opts={...DEFAULTS,...options,split:{...DEFAULTS.split,...options.split},gates:{...DEFAULTS.gates,...options.gates},bootstrap:{...DEFAULTS.bootstrap,...options.bootstrap}};
 const {scored,cold,noDefense}=build(rows,market,opts),dates=[...new Set(scored.map(r=>r.date))].sort();
 const a=Math.floor(dates.length*opts.split.train),b=Math.floor(dates.length*(opts.split.train+opts.split.validation));
 const cut1=dates[a],cut2=dates[b],train=scored.filter(r=>r.date<cut1),val=scored.filter(r=>r.date>=cut1&&r.date<cut2),hold=scored.filter(r=>r.date>=cut2);
 const dev=train.concat(val),holdPlayers=new Set(hold.map(r=>r.playerId)).size,holdDates=new Set(hold.map(r=>r.date)).size,reasons=[];
 if(dev.length<opts.gates.minDevelopmentRows)reasons.push("development rows "+dev.length+" < "+opts.gates.minDevelopmentRows);
 if(hold.length<opts.gates.minHoldoutRows)reasons.push("holdout rows "+hold.length+" < "+opts.gates.minHoldoutRows);
 if(holdPlayers<opts.gates.minHoldoutPlayers)reasons.push("holdout players "+holdPlayers+" < "+opts.gates.minHoldoutPlayers);
 if(holdDates<opts.gates.minHoldoutDates)reasons.push("holdout dates "+holdDates+" < "+opts.gates.minHoldoutDates);
 const base={market,cold,noDefense,scoredRows:scored.length};
 if(reasons.length)return {...base,status:"insufficient_data",reasons,claim:"none: sample floors not met; no accuracy is reported"};
 const keys=opts.shrinkK.map(k=>"DVP_"+k),devMae=Object.fromEntries(keys.map(k=>[k,score(dev,k).mae]));
 const selected=keys.reduce((m,k)=>devMae[k]<devMae[m]?k:m,keys[0]);
 const vs=pairedDelta(hold,selected,"BASE",opts.bootstrap),vsAdj=pairedDelta(hold,selected,"BASE",{...opts.bootstrap,alpha:.05/opts.familySize}),hs=score(hold,selected),hb=score(hold,"BASE");
 const byPos={};for(const p of new Set(hold.map(r=>r.position))){const x=hold.filter(r=>r.position===p);byPos[p]={BASE:score(x,"BASE"),[selected]:score(x,selected),rows:x.length};}
 const nominal=vs.ci95[1]<0,adjOk=vsAdj.ci95[1]<0;
 const verdict=nominal&&!adjOk?"nominal improvement does NOT survive the multiplicity adjustment across the market family; not a finding":nominal?"DvP adjustment beats the history-only baseline on the untouched holdout (CI excludes zero before and after multiplicity adjustment)":vs.ci95[0]>0?"DvP adjustment is WORSE than the history-only baseline on the holdout":"DvP adjustment is not distinguishable from the history-only baseline on the holdout (95% CI includes zero)";
 return {...base,status:"evaluated",split:{trainEnd:cut1,validationEnd:cut2,developmentRows:dev.length},selectedByDevelopmentMae:selected,developmentMae:devMae,
  holdout:{rows:hold.length,players:holdPlayers,dates:holdDates,from:cut2,baseline:hb,selected:hs,usedDefenseShare:r4(hold.filter(r=>r.usedDefense).length/hold.length),byPosition:byPos},
  selectedMinusBaselineMae:vs,multiplicityAdjusted:{familySize:opts.familySize,alpha:vsAdj.alpha,ci:vsAdj.ci95,excludesZero:vsAdj.ci95[1]<0||vsAdj.ci95[0]>0,note:"Bonferroni over the pre-declared market family; an unadjusted win that fails this is not a finding"},relativeMaeChange:r4((hs.mae-hb.mae)/hb.mae),verdict,claim:"retrospective chronological evidence only; no model promoted"};
}
module.exports={evaluateMarket,currentFactors,build,MARKETS,DEFAULTS,score};
