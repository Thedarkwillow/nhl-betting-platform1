"use strict";
// Per-slice prospective qualification from ARCHIVED PREGAME predictions only (challenger-pregame-v1), graded
// independently. A slice is (model revision, platform, tier, sport, market). Each slice qualifies on its own; no
// slice waits for others or for newer models. Gates (unchanged): >=10 untouched slates and >=300 graded rows; the
// model's Brier must beat the identical-row historical-frequency baseline with a slate-clustered 95% interval below
// zero; calibration error (binned) <= 0.05. No hit-probability thresholds; no payout ranking (collected only).
const dt=Date.parse;
const GATES={slates:10,rows:300,maxCalibrationError:0.05};
function ece(xs){const b=Array.from({length:10},()=>({n:0,p:0,y:0}));for(const x of xs){const k=Math.min(9,Math.floor(x.p*10));b[k].n++;b[k].p+=x.p;b[k].y+=x.y;}
 return xs.length?b.reduce((s,v)=>s+(v.n?v.n*Math.abs(v.p/v.n-v.y/v.n):0),0)/xs.length:null;}
function clusteredDiff(xs,seed=20261210,reps=1000){const by=new Map();for(const x of xs)(by.get(x.slate)??by.set(x.slate,[]).get(x.slate)).push((x.p-x.y)**2-(x.h-x.y)**2);
 const cl=[...by.values()];if(cl.length<2)return null;let st=seed>>>0;const rnd=()=>{st=(st*1664525+1013904223)>>>0;return st/4294967296;};const d=[];
 for(let i=0;i<reps;i++){let s=0,n=0;for(let j=0;j<cl.length;j++){const c=cl[Math.floor(rnd()*cl.length)];for(const v of c){s+=v;n++;}}d.push(s/n);}d.sort((a,b)=>a-b);
 const all=cl.flat();return {mean:all.reduce((a,b)=>a+b,0)/all.length,ci95:[d[Math.floor(reps*0.025)],d[Math.floor(reps*0.975)-1]]};}
// snapshots: [{readbackAt, rows:[{platform,sport,market,tier,offerId,asOf,startAt,pHigher:{v1..v4}}]}]; grades: graded rows.
const r4=v=>Math.round(v*1e4)/1e4;
function evaluate(snapshots,grades){
 // Every grade row is kept with its status so each archived prediction that does not count is classified, never
 // silently dropped. Identity must agree on sport, market and line whenever both sides record them.
 const g=new Map();for(const r of grades)g.set(JSON.stringify([r.platform,r.offerId,r.asOf]),r);
 const slices=new Map(),rejected={noRevision:0,byGroup:{}},seen=new Set();
 const bump=(x,why)=>{const k=[x.platform,x.sport,x.tier??"standard"].join("|"),b=rejected.byGroup[k]??={};b[why]=(b[why]??0)+1;};
 const same=(a,b)=>a==null||b==null||String(a)===String(b);
 for(const s of snapshots)for(const x of s.rows){
  const key=JSON.stringify([x.platform,x.offerId,x.asOf]);
  if(!(dt(s.readbackAt)<dt(x.startAt)-15*60000)){bump(x,"lateArchive");continue;}
  const r=g.get(key);if(!r){bump(x,"missingGrade");continue;}
  if(!same(x.sport,r.sport)||!same(x.market,r.market)||!(x.line==null||r.line==null||Number(x.line)===Number(r.line))){bump(x,"identityMismatch");continue;}
  if(r.outcome==="pending"){bump(x,"pending");continue;}if(r.outcome==="void"){bump(x,"void");continue;}if(r.outcome==="push"){bump(x,"push");continue;}
  if(!["higher","lower"].includes(r.outcome)){bump(x,"otherOutcome");continue;}
  // Secondary (Odds API) offers carry no grade-side baseline: use the historical frequency the snapshot archived
  // pregame on the row itself (never recomputed after the game).
  const y=r.outcome==="higher"?1:0,h=r.baseline&&(r.baseline.higher+r.baseline.lower)>0?r.baseline.higher/(r.baseline.higher+r.baseline.lower):
   x.secondarySource===true&&Number.isFinite(x.historicalHigher)&&x.historicalHigher>0&&x.historicalHigher<1?x.historicalHigher:null;
  if(h==null){bump(x,"missingBaseline");continue;}
  if(!seen.has(key)){seen.add(key);bump(x,"decided");}
  for(const [m,p] of Object.entries(x.pHigher)){if(!Number.isFinite(p))continue;
   // Exact revision from the archived snapshot document itself (never inferred from the alias). V5 is development
   // (layer weights refit daily), so its slices are reported but never qualify until it is frozen with a reserve.
   const rev=m==="v5"?s.v5?.revision:s.revisions?.[m];if(!/^[0-9a-f]{16}$/.test(String(rev??""))){rejected.noRevision++;continue;}
   const k=JSON.stringify([m,rev,x.platform,x.tier??"standard",x.sport,x.market]);
   const a=slices.get(k)??slices.set(k,new Map()).get(k);a.set(key,{p,h,y,slate:String(x.asOf).slice(0,10)});}}
 const out=[];
 for(const [k,m] of slices){const xs=[...m.values()],[model,modelRevision,platform,tier,sport,market]=JSON.parse(k),slates=new Set(xs.map(x=>x.slate)).size,frozen=!/^v5/.test(model);
  const brier=xs.reduce((s,x)=>s+(x.p-x.y)**2,0)/xs.length,base=xs.reduce((s,x)=>s+(x.h-x.y)**2,0)/xs.length,e=ece(xs),d=xs.length>=GATES.rows&&slates>=GATES.slates?clusteredDiff(xs):null;
  const qualified=frozen&&slates>=GATES.slates&&xs.length>=GATES.rows&&!!d&&d.ci95[1]<0&&e<=GATES.maxCalibrationError;
  // Side the model leans to (p>=0.5 Higher, else Lower) and how often that side won; informational only.
  const side=k=>{const v=xs.filter(x=>(x.p>=0.5)===(k==="higher"));return {n:v.length,won:v.filter(x=>x.y===(k==="higher"?1:0)).length};};
  out.push({model,modelRevision,frozen,platform,tier,sport,market,slates,rows:xs.length,bySide:{higher:side("higher"),lower:side("lower")},brier:Math.round(brier*1e5)/1e5,historicalBrier:Math.round(base*1e5)/1e5,
   // Informational baselines (never part of the gate): Always-Higher hit rate is the actual Higher share; picks take the side
   // with p>=0.5 for the model and h>=0.5 for the historical-frequency baseline.
   meanP:r4(xs.reduce((t,x)=>t+x.p,0)/xs.length),alwaysHigherHitRate:r4(xs.filter(x=>x.y===1).length/xs.length),
   modelHitRate:r4(xs.filter(x=>(x.p>=0.5?1:0)===x.y).length/xs.length),historicalHitRate:r4(xs.filter(x=>(x.h>=0.5?1:0)===x.y).length/xs.length),calibrationError:e==null?null:Math.round(e*1e4)/1e4,
   brierDiffVsHistorical:d?{mean:Math.round(d.mean*1e5)/1e5,ci95:d.ci95.map(v=>Math.round(v*1e5)/1e5)}:null,qualified});}
 out.sort((a,b)=>b.rows-a.rows);Object.defineProperty(out,"rejected",{value:rejected});return out;
}
// Informational rollup per (model revision, platform, sport, tier) across markets, so Standard, Goblin, Demon and Underdog
// alternate tiers are compared separately. Row-weighted means; qualification is still decided per market slice only.
function rollup(slices){
 const g=new Map();
 for(const s of slices){const k=JSON.stringify([s.model,s.modelRevision,s.platform,s.sport,s.tier]);
  const a=g.get(k)??g.set(k,{model:s.model,modelRevision:s.modelRevision,frozen:s.frozen,platform:s.platform,sport:s.sport,tier:s.tier,markets:0,rows:0,maxSlates:0,qualifiedMarkets:0,w:{brier:0,historicalBrier:0,meanP:0,alwaysHigherHitRate:0,modelHitRate:0,historicalHitRate:0}}).get(k);
  a.markets++;a.rows+=s.rows;a.maxSlates=Math.max(a.maxSlates,s.slates);if(s.qualified)a.qualifiedMarkets++;for(const f of Object.keys(a.w))a.w[f]+=(s[f]??0)*s.rows;}
 return [...g.values()].map(({w,...a})=>({...a,...Object.fromEntries(Object.entries(w).map(([f,v])=>[f,a.rows?Math.round(v/a.rows*1e4)/1e4:null])),
  brierVsHistorical:a.rows?Math.round((w.brier-w.historicalBrier)/a.rows*1e5)/1e5:null})).sort((x,y)=>x.sport.localeCompare(y.sport)||x.tier.localeCompare(y.tier)||x.model.localeCompare(y.model));
}
module.exports={evaluate,rollup,GATES,ece};
