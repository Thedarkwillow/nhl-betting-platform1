"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const R=require("../src/esports-calibration-review.cjs"),C=require("../src/esports-cod-offers.cjs");
const H=3600000,T0=Date.parse("2026-12-01T00:00:00Z");
// Synthetic matches: the line is the true mean; the frozen model adds its own error, so it is overconfident.
function rows({matches=80,noise=5,seed=3}={}){
 let s=seed;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};const out=[];
 for(let m=0;m<matches;m++)for(let k=0;k<8;k++){const line=28.5+Math.floor(rnd()*6),actual=Math.round(line+(rnd()+rnd()+rnd()-1.5)*14),mean=line+(rnd()-0.5)*2*noise,f=C.sides(mean,0.02,line);
  if(actual===line)continue;out.push({t:T0+m*12*H,startMs:T0+m*12*H+2*H,matchId:m,line,actual,outcome:actual>line?"higher":"lower",tier:"standard",
   forecast:{model:{mean,alpha:0.02,...f},recentAverage:{...f},historicalFrequency:k?null:{pHigher:0.5,pLower:0.5}}});}
 return out;
}
test("an overconfident model gets a slope below one, and shrinking to an accurate line scores better",()=>{
 const r=R.review(rows());a.ok(r.calibrationFit.slope<0.6);a.ok(r.scores.lineBlend75.brier<r.scores.frozenModel.brier);
 a.equal(r.comparisons.lineBlend75.brierMinusFrozenModel.verdict,"better");a.ok(r.modelAbsoluteError>r.lineAbsoluteError);
 a.equal(r.baselines.recentAverage.frozenModelMinusBaseline.mean,0);a.ok(r.baselines.historicalFrequency.rows<r.rows);
});
test("walk-forward recalibration uses only results available before each forecast",()=>{
 const x=rows({matches:30}).map(q=>({t:q.t,startMs:q.startMs,matchId:q.matchId,y:q.outcome==="higher"?1:0,p:R.pOf(q.forecast.model)}));
 const base=R.walkForward(x);a.equal(base[0].trained,0);a.ok(Math.abs(base[0].p-x[0].p)<1e-12);
 const cut=x.findIndex(q=>q.matchId===20);const flipped=x.map((q,i)=>i>=cut?{...q,y:1-q.y}:q),again=R.walkForward(flipped);
 a.deepEqual(again.filter((_,i)=>x[i].matchId<=20),base.filter((_,i)=>x[i].matchId<=20));
 a.notDeepEqual(again.at(-1),base.at(-1));
 for(const [i,q] of x.entries())a.equal(base[i].trained,x.filter(z=>z.startMs+6*H<=q.t).length);
});
test("intervals resample matches, small samples get no verdict, and pushes or unusable rows are left out",()=>{
 const r=R.review(rows({matches:5}));a.equal(r.comparisons.frozenModel.brierMinusConstantHalf.verdict,"too_few_matches");
 const x=rows({matches:12}),z=R.review([...x,{...x[0],outcome:"push"},{...x[0],forecast:{model:{pHigher:0.5,pLower:0.5}}}]);
 a.equal(z.rows,x.length);a.equal(z.unusableRows,1);a.equal(R.review([]).status,"no_rows");
 const same=[0,1].flatMap(()=>x);a.deepEqual(R.review(same).comparisons.frozenModel.brierMinusConstantHalf.ci95,R.review(x).comparisons.frozenModel.brierMinusConstantHalf.ci95);
});
test("the archive review reads only, keeps tiers apart, drops misbound rows and publishes no identifiers",async()=>{
 const {run}=require("../scripts/review-esports-calibration.cjs"),{sha}=require("../scripts/morning-board-identity-join.cjs");
 const store=new Map(),B="morning/esports-valorant-forecast-v1",key=B+"/2026-12-12/VALORANT-x.json",start="2026-12-12T12:00:00Z";
 const row=(k,tier,at)=>({offerKey:k,startAt:start,line:30.5,maps:[1,2],tier,bp:{matchId:9,matchStartAt:at,playerId:5,teamId:1,opponentId:2},forecast:{model:{mean:31,alpha:0.02,pHigher:0.52,pLower:0.48}}});
 store.set(B+"/index/1.json",JSON.stringify({key,at:"2026-12-12T08:00:00Z"}));
 store.set(key,JSON.stringify({forecastAt:"2026-12-12T08:00:00Z",vlrClock:"utc_from_eastern",rows:[row("a","standard",start),row("b","demon",start),row("c","standard","2026-12-12T17:00:00Z")]}));
 store.set(B+"/grades/"+sha(Buffer.from(key)).slice(0,32)+".json",JSON.stringify({results:["a","b","c"].map(offerKey=>({offerKey,status:"graded",outcome:"higher",actual:35}))}));
 const arc={read:async(k,o)=>{if(store.has(k))return Buffer.from(store.get(k));if(o?.missingOk)return null;throw Error("missing");},putIfAbsent:()=>{throw Error("no writes");}};
 const x=await run(arc,{now:()=>new Date(T0)});
 a.deepEqual(Object.keys(x.results.VALORANT.byTier),["demon","standard"]);a.equal(x.results.VALORANT.byTier.standard.rows,1);a.equal(x.results.VALORANT.archive.bindingClockExcluded,1);
 a.deepEqual(x.results.COD.byTier,{});
});
