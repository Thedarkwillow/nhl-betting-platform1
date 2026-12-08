"use strict";
// Development evidence for challenger v3 on historical player-games (no graded forecasts, no network, no paid calls).
// Train on games that started before the cut; score every later official player-game in the same markets by the
// exact-outcome log score, MAE and exact-threshold proxy Brier (line = the player's prior-10 median + 0.5). These are
// development diagnostics on proxy thresholds, not offered-line forecast performance.
const fs=require("node:fs"),path=require("node:path");
const v3=require("../src/full-context-v3.cjs"),v2=require("../src/full-context-v2.cjs");
const {history}=require("./morning-paper-research.cjs");
const dt=Date.parse,finite=Number.isFinite,r4=x=>finite(x)?Math.round(x*1e4)/1e4:null;
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
function empiricalLog(prior,y){const v=prior.slice(0,20).map(x=>x.value),m=Math.max(0.05,mean(v));const c=v.filter(x=>x===y).length;
 return Math.log(0.8*(c+0.1)/(v.length+0.1*(Math.max(...v,y)+1))+0.2*Math.exp(v3.logPmf("poisson",y,m,{})));}
function run({root=path.join(__dirname,".."),cut="2026-11-01",markets=null,ablate=false,end=new Date().toISOString()}={}){
 const finals=history(root,end,{context:true}),cutMs=dt(cut+"T08:00:00Z");
 const mk=markets??[...new Set(finals.map(v=>v.sport+"|"+v.market))].sort();
 const {rows}=v3.trainingRows(finals,{cutMs:Infinity,markets:mk});// all rows; features use only earlier games
 const out={kind:"challenger_v3_historical_development_v1",cut,generatedAt:end,label:"development evidence on historical player-games and proxy thresholds; not offered-line performance",markets:{}};
 for(const m of mk){
  const all=(rows.get(m)??[]).sort((a,b)=>a.t-b.t),train=all.filter(x=>x.t<cutMs),test=all.filter(x=>x.t>=cutMs);
  if(train.length<400||test.length<50){out.markets[m]={status:"insufficient_rows",train:train.length,test:test.length};continue;}
  const M=v3.fitMarket3(train),B=v3.fitMarket3(train,v2.FEATURES,{forceStructure:"direct",forceFamily:train.some(x=>x.y<0)?"dnorm":"negbin"});if(!M||!B)continue;
  const res={train:train.length,test:test.length,structure:M.structure,family:M.family,validationLogScore:M.validationLogScore,
   params:Object.fromEntries(Object.entries(M.params).map(([k,v])=>[k,r4(v)])),workloadRelSd:M.P.two?r4(M.P.two.relSd):null};
  const acc={v3:[],v2eq:[],pois:[]},mae={v3:[],v2eq:[],pois:[]},brier={v3:[],v2eq:[]};let cover=0;
  for(const x of test){const a=v3.predict(M,x,NaN),b=v3.predict(B,x,NaN),ps=Math.max(0.05,x.f.season);
   acc.v3.push(v3.logScore(M,x,x.y));acc.v2eq.push(v3.logScore(B,x,x.y));acc.pois.push(v3.logPmf("poisson",x.y,ps,{}));
   mae.v3.push(Math.abs(a.mu-x.y));mae.v2eq.push(Math.abs(b.mu-x.y));mae.pois.push(Math.abs(ps-x.y));
   // central 80% predictive interval coverage
   const lo=v3.thresholds(M.family,a.comps,M.params,Math.floor(a.mu-1.2816*a.sd)),hiQ=v3.thresholds(M.family,a.comps,M.params,Math.ceil(a.mu+1.2816*a.sd));
   if(x.y>=Math.floor(a.mu-1.2816*a.sd)&&x.y<=Math.ceil(a.mu+1.2816*a.sd))cover++;
   const line=Math.floor(x.f.m10)+0.5;const ta=v3.thresholds(M.family,a.comps,M.params,line),tb=v3.thresholds(B.family,b.comps,B.params,line);
   if(finite(ta.pHigher)&&finite(tb.pHigher)){const y=x.y>line?1:0;brier.v3.push((ta.pHigher-y)**2);brier.v2eq.push((tb.pHigher-y)**2);}}
  res.logScore=Object.fromEntries(Object.entries(acc).map(([k,v])=>[k,r4(mean(v))]));res.mae=Object.fromEntries(Object.entries(mae).map(([k,v])=>[k,r4(mean(v))]));
  res.proxyBrier=Object.fromEntries(Object.entries(brier).map(([k,v])=>[k,r4(mean(v))]));res.proxyRows=brier.v3.length;res.interval80Coverage=r4(cover/test.length);
  if(ablate){res.ablationLogScore={};// positive = the group helps (log score lost when removed)
   for(const [g,drop] of Object.entries(v3.GROUPS)){const A=v3.fitMarket3(train,v3.ALL_NAMES.filter(k=>!drop.includes(k)),{forceStructure:M.structure,forceFamily:M.family});if(!A)continue;
    res.ablationLogScore[g]=r4(mean(test.map(x=>v3.logScore(M,x,x.y)-v3.logScore(A,x,x.y))));}}
  out.markets[m]=res;
 }
 return out;
}
if(require.main===module){const a=process.argv.slice(2),o={};for(const x of a){const [k,v]=x.replace(/^--/,"").split("=");o[k]=v??true;}
 const r=run({cut:o.cut??"2026-11-01",markets:o.markets?o.markets.split(","):null,ablate:!!o.ablate});
 if(o.out){if(!/^data\/challenger-v3-history-development\.json$/.test(o.out))throw Error("invalid_output");fs.writeFileSync(o.out,JSON.stringify(r)+"\n");}
 console.log(JSON.stringify(r));}
module.exports={run};
