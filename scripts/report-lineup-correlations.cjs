"use strict";
const {readSettlement}=require("../src/settlement-archive.cjs");
// Empirical outcome correlations between graded research forecasts, by lineup relation, for the research lineup engine.
// Reads the immutable settlement chain (restricted), deduplicates forecasts, and publishes aggregates only.
// Residual r = (y - p)/sqrt(p(1-p)) with p the frozen P(Higher) and y = 1 when the outcome was Higher; pushes and voids
// excluded. Pairs are formed within a Pacific slate day. Correlation of residuals ~ phi; the latent (Gaussian copula)
// value is approximated by sin(pi/2 * phi). Intervals: slate-clustered bootstrap. Different-game pairs are sampled.
const fs=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const KIND="public_lineup_correlation_evidence_v1",BASE="morning/paper-cal-v1/assessments/";
// Frozen champion probability is {higher,lower,tie}; P(Higher) excludes the tie mass, as graded.
const pHigher=x=>typeof x==="number"?x:x&&x.higher+x.lower>0?x.higher/(x.higher+x.lower):NaN;
const fKey=r=>JSON.stringify([r.platform,r.sport,r.market,r.period,r.eventId,r.playerId,r.line,r.tier]);
function relation(a,b){
 if(a.playerId===b.playerId&&a.eventId===b.eventId)return "samePlayer";
 if(a.eventId!==b.eventId)return "differentGame";
 return a.team&&b.team&&a.team===b.team?"sameTeamSameGame":"opponentsSameGame";
}
function resid(r){const p=Math.min(0.98,Math.max(0.02,Number(r.probability)));return (r.y-p)/Math.sqrt(p*(1-p));}
// Pair counts and six sufficient statistics are additive across whole slate clusters.
// Keep the original ordered pair population and RNG draw sequence, without expanding
// a wide slate into a variadic stack argument or allocating all bootstrap pairs.
const moments=()=>[0,0,0,0,0,0];
function add(m,x,y){m[0]++;m[1]+=x;m[2]+=y;m[3]+=x*x;m[4]+=y*y;m[5]+=x*y;return m;}
function merge(m,q){for(let j=0;j<6;j++)m[j]+=q[j];return m;}
function correlation([n,sx,sy,sxx,syy,sxy]){if(n<30)return null;const cov=sxy/n-sx/n*sy/n,vx=sxx/n-(sx/n)**2,vy=syy/n-(sy/n)**2;return vx>0&&vy>0?cov/Math.sqrt(vx*vy):null;}
function corr(pairs){const m=moments();for(const [x,y] of pairs)add(m,x,y);return correlation(m);}
function analyze(rows,{seed=20261209,reps=400,maxDiff=4000}={}){
 let st=seed>>>0;const rnd=()=>{st=(st*1664525+1013904223)>>>0;return st/4294967296;};
 const bySlate=new Map();for(const r of rows)(bySlate.get(r.slate)??bySlate.set(r.slate,[]).get(r.slate)).push(r);
 const pairs={samePlayer:new Map(),sameTeamSameGame:new Map(),opponentsSameGame:new Map(),differentGame:new Map()},marketPairs=new Map();
 const bucket=(m,k)=>m.get(k)??m.set(k,moments()).get(k);
 for(const [slate,list] of bySlate){
  const byEvent=new Map();for(const r of list)(byEvent.get(r.eventId)??byEvent.set(r.eventId,[]).get(r.eventId)).push(r);
  for(const g of byEvent.values())for(let i=0;i<g.length;i++)for(let j=i+1;j<g.length;j++){const a=g[i],b=g[j],rel=relation(a,b);
   add(bucket(pairs[rel],slate),a.z,b.z);
   if(rel==="samePlayer"){const k=a.sport+"|"+[a.market,b.market].sort().join("~");add(bucket(marketPairs,k),a.z,b.z);}}
  const dg=bucket(pairs.differentGame,slate);
  for(let k=0;k<maxDiff&&list.length>1;k++){const a=list[Math.floor(rnd()*list.length)],b=list[Math.floor(rnd()*list.length)];if(a.eventId!==b.eventId)add(dg,a.z,b.z);}
 }
 const summarize=m=>{const cl=[...m.values()].filter(x=>x[0]),all=cl.reduce((a,b)=>merge(a,b),moments()),phi=correlation(all);if(phi===null)return {pairs:all[0],slates:cl.length,status:"insufficient_pairs"};
  const boot=[];if(cl.length>=2)for(let i=0;i<reps;i++){const sample=moments();for(let j=0;j<cl.length;j++)merge(sample,cl[Math.floor(rnd()*cl.length)]);const c=correlation(sample);if(c!==null)boot.push(c);}
  boot.sort((x,y)=>x-y);const lat=x=>Math.round(Math.sin(Math.PI/2*x)*1000)/1000,r3=x=>Math.round(x*1000)/1000;
  const ci=boot.length>=50?[boot[Math.floor(boot.length*0.025)],boot[Math.floor(boot.length*0.975)-1]]:null;
  return {pairs:all[0],slates:cl.length,phi:r3(phi),phi95:ci&&ci.map(r3),latent:lat(phi),latent95:ci&&ci.map(lat)};};
 const out={relations:Object.fromEntries(Object.entries(pairs).map(([k,m])=>[k,summarize(m)])),samePlayerMarketPairs:{}};
 for(const [k,v] of [...marketPairs].sort((a,b)=>b[1][0]-a[1][0]).slice(0,25))out.samePlayerMarketPairs[k]=summarize(new Map([["all",v]]));
 return out;
}
async function run(a,{now=()=>new Date(),lookbackDays=30}={}){
 const t=Date.parse(now().toISOString()),kept=new Map();let docs=0;
 for(let i=0;i<=lookbackDays;i++){const d=dayClock(t-i*86400000).date;
  for(const key of [BASE+d+".json",BASE+d+"-recovery.json"]){let got;try{got=await readSettlement(a,key);}catch(e){if(e?.message==="invalid_settlement_archive")continue;throw e;}if(!got)continue;const doc=got.doc;
   if(doc?.kind!=="restricted_morning_paper_settlement_v1")continue;docs++;
   for(const r of doc.grades??[]){if(!["higher","lower"].includes(r.outcome)||!Number.isFinite(pHigher(r.probability)))continue;const k=fKey(r);if(!kept.has(k))kept.set(k,r);}}}
 const rows=[...kept.values()].map(r=>({sport:r.sport,market:r.market,eventId:String(r.eventId),playerId:String(r.playerId),team:r.team??r.identity?.team??null,
  slate:dayClock(Date.parse(r.asOf)).date,y:r.outcome==="higher"?1:0,probability:pHigher(r.probability)})).map(r=>({...r,z:resid(r)}));
 const res=analyze(rows);
 return {kind:KIND,generatedAt:new Date(t).toISOString(),researchOnly:true,modelApproved:false,paidRequests:0,sources:{settlementDocuments:docs,lookbackDays,uniqueDecidedForecasts:rows.length},
  method:"correlation of standardized residuals (outcome minus frozen P(Higher)) between forecast pairs in the same slate day; latent value sin(pi/2*phi) for the Gaussian copula; slate-clustered bootstrap 95% intervals; different-game pairs sampled",
  use:"research lineup engine correlation ranges; not a recommendation; pushes and voids excluded",...res};
}
function validatePublic(x){if(x?.kind!==KIND||x.modelApproved!==false||x.paidRequests!==0||/"(playerId|eventId|offerId|player|team)"/.test(JSON.stringify(x)))throw Error("lineup_correlation_contract");return true;}
if(require.main===module)(async()=>{const target=process.argv[2];if(target!=="data/lineup-correlation-evidence.json")throw Error("invalid_output");
 const out=await run(archiveFrom(process.env));validatePublic(out);fs.writeFileSync(target,JSON.stringify(out)+"\n");console.log(JSON.stringify({sources:out.sources,relations:out.relations}));
})().catch(e=>{console.error(JSON.stringify({status:"lineup_correlation_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={pHigher,relation,resid,corr,analyze,run,validatePublic,KIND};
