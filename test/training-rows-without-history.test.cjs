"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const T=require("../src/tier-challenger-evaluation.cjs"),frozen=require("../src/model-challenger-evaluation.cjs"),v2=require("../src/challenger-v2-evaluation.cjs");
// Synthetic NHL shots: 24 players, one game a day from Oct 1, all finals official.
const DAY=86400000,start=Date.parse("2026-10-01T23:00:00Z"),iso=t=>new Date(t).toISOString();
const TEAMS=["TOR","BOS","MTL","NYR"],finals=[];
for(let d=0;d<75;d++)for(let p=0;p<24;p++){
 const t=start+d*DAY,k=p%4,o=(k+1+d%3)%4;
 finals.push({sport:"NHL",market:"sog",playerId:"p"+p,eventId:"g"+d+"-"+[k,o].sort().join(""),team:TEAMS[k],opponent:TEAMS[o],officialFinal:true,
  value:(p*7+d*(3+p%5))%6,startAt:iso(t),availableAt:iso(t+4*3600000),workload:{unit:"shifts",value:15+(p+d)%10}});
}
const grades=finals.filter(v=>Date.parse(v.startAt)>=start+62*DAY).map((v,i)=>{
 const line=(i%4)+0.5,p=0.3+(i%40)/100;
 return {platform:i%2?"PrizePicks":"Underdog",sport:v.sport,market:v.market,period:"full_game",eventId:v.eventId,playerId:v.playerId,offerId:"o"+i,line,tier:"standard",
  team:v.team,opponent:v.opponent,startAt:v.startAt,asOf:v.startAt.slice(0,10)+"T14:00:00.000Z",officialFinalAt:v.availableAt,outcome:v.value>line?"higher":"lower",
  probability:i%50?{higher:p,lower:1-p}:null,baseline:{higher:0.5,lower:0.5}};
});
test("standard training rows are the same rows without the unused comparison forecasts",()=>{
 const full=v2.buildRows(grades,finals).rows,bare=T.stdTrainingRows(grades),pick=r=>[r.sport,r.market,r.platform,r.slate,r.t,r.y,r.g,r.c.champion];
 a.ok(full.length>250&&full.length<grades.length);
 a.deepEqual(bare.map(pick),full.map(pick));
 a.ok(full.some(r=>Number.isFinite(r.c.distribution))&&bare.every(r=>r.c.distribution===undefined));
});
test("each distinct opponent factor is computed once and equals the frozen value",()=>{
 const idx=frozen.indexHistory(finals);let scans=0;const get=idx.byMarket.get.bind(idx.byMarket);idx.byMarket.get=k=>{scans++;return get(k);};
 for(const g of grades)a.deepEqual(T.opponentFactor(idx,g),frozen.opponentFactor(idx,g));
 const distinct=new Set(grades.map(g=>g.asOf+"|"+g.opponent)).size;
 a.equal(scans,grades.length+distinct);
 const other=frozen.indexHistory(finals.slice(0,600));
 a.deepEqual(T.opponentFactor(other,grades[0]),frozen.opponentFactor(other,grades[0]));
});
test("V1 to V4 values are bit-identical with bare rows",()=>{
 const idx=frozen.indexHistory(finals),none=frozen.indexHistory([]),slates=[...new Set(grades.map(g=>frozen.slateOf(g.asOf)))].sort(),cut=slates[8];
 const ctx={nba:null,nfl:null,nhl:require("../src/nhl-context-v4.cjs").buildNhlContext(finals),skipAblation:true};
 const run=(std,ix)=>["v1","v2","v3","v4"].map(m=>{
  const rows=grades.filter(g=>frozen.slateOf(g.asOf)>=cut).map(g=>({sport:g.sport,market:g.market,platform:g.platform,tier:g.tier,slate:frozen.slateOf(g.asOf),t:Date.parse(g.asOf),y:NaN,g,c:{...frozen.challengers(g,ix)}}));
  T.scoreModel(m,rows,std,finals,idx,cut,ctx);return rows.map(r=>[r.c.champion,r.c[T.KEYS[m]]??null]);});
 const before=run(v2.buildRows(grades,finals).rows,idx),after=run(T.stdTrainingRows(grades),none);
 a.deepEqual(after,before);
 for(const m of before)a.ok(m.some(([,p])=>Number.isFinite(p)));
});
