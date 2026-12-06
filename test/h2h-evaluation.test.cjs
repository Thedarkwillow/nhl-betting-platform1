"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {evaluateH2H,build,DEFAULTS}=require("../src/h2h-evaluation.cjs");
function rng(seed){let a=seed>>>0;return()=>{a=(a+0x6D2B79F5)|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const T0=Date.parse("2023-09-07T00:00:00Z"),D=864e5,spec={stat:"y",positions:["RB"],floor:5};
function world({h2h=0,noise=5,seed=3}={}){const rnd=rng(seed),rows=[],teams=Array.from({length:8},(_,i)=>"T"+i),base=new Map(),aff=new Map();
 for(let w=0;w<60;w++)for(let g=0;g<4;g++){const a=teams[(g*2+w)%8],b=teams[(g*2+1+w*3)%8];if(a===b)continue;const s=new Date(T0+w*7*D+g*36e5).toISOString();
  for(const [tm,o] of [[a,b],[b,a]])for(let p=0;p<3;p++){const id=tm+"_"+p;if(!base.has(id))base.set(id,30+rnd()*30);const k=id+"|"+o;if(!aff.has(k))aff.set(k,(rnd()-.5)*2*h2h);
   rows.push({playerId:id,team:tm,opponent:o,position:"RB",gameId:"G"+w+g,startAt:s,stats:{y:Math.max(0,base.get(id)+aff.get(k)+(rnd()-.5)*2*noise)}});}}
 return rows;}
const g={gates:{minDevelopmentRows:100,minHoldoutRows:50,minHoldoutPlayers:8,minHoldoutDates:3}};
test("a real persistent matchup effect is detected",()=>{const r=evaluateH2H(world({h2h:15,noise:3}),"y",spec,g);assert.equal(r.status,"evaluated");assert.ok(r.selectedMinusBaselineMae.ci95[1]<0);});
test("no matchup effect: no improvement claim; noise-only H2H is not worse by design alone",()=>{const r=evaluateH2H(world({h2h:0,noise:10}),"y",spec,g);assert.equal(r.status,"evaluated");assert.ok(!(r.selectedMinusBaselineMae.ci95[1]<0));});
test("insufficient data is stated, not scored",()=>{const r=evaluateH2H(world().slice(0,80),"y",spec);assert.equal(r.status,"insufficient_data");assert.match(r.claim,/no accuracy/);});
test("future meetings cannot change earlier predictions",()=>{const rows=world(),cut=Date.parse(rows[Math.floor(rows.length*.6)].startAt);
 const a=build(rows,spec,DEFAULTS).scored,b=build(rows.map(r=>Date.parse(r.startAt)>cut?{...r,stats:{y:9999}}:r),spec,DEFAULTS).scored;
 const e=x=>x.filter(r=>r.t<=cut).map(r=>JSON.stringify([r.playerId,r.t,r.preds]));assert.deepEqual(e(a),e(b));});
test("same-clock rows never inform each other",()=>{const rows=world(),t=rows[rows.length-1].startAt,same=rows.filter(r=>r.startAt===t);
 const m=rows.map(r=>r===same[0]?{...r,stats:{y:5000}}:r),f=x=>build(x,spec,DEFAULTS).scored.filter(r=>new Date(r.t).toISOString()===t&&r.playerId!==same[0].playerId).map(r=>JSON.stringify(r.preds));
 assert.deepEqual(f(m),f(rows));});
test("holdout poisoning cannot change the selected shrinkage",()=>{const rows=world({h2h:8}),a=evaluateH2H(rows,"y",spec,g),from=a.holdout.from;
 const p=evaluateH2H(rows.map(r=>r.startAt.slice(0,10)>=from?{...r,stats:{y:r.stats.y*4}}:r),"y",spec,g);assert.equal(p.selectedByDevelopmentMae,a.selectedByDevelopmentMae);assert.deepEqual(p.developmentMae,a.developmentMae);});
