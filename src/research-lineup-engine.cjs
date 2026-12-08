"use strict";
// Research-only 2-6 pick lineup evaluation. Nothing here is a recommendation or places an entry.
// Joint outcomes: Gaussian copula over leg hit probabilities, correlation by leg relationship. Push/void legs drop
// out and the lineup is paid at the reduced size (below two picks: refund). Model uncertainty: each leg's
// probability is resampled from its standard deviation, giving an EV interval. Payouts: only verified first-party
// reference tables are used; anything else reports EV as unverified.
const {STANDARD:PP}=require("./prizepicks-payouts.cjs");
const {summarize}=require("./lineup-dependence-bounds-research.cjs");
// Underdog first-party reference (help center, 2026-09-25): only the 2-pick Standard example (3.5x) is verified.
const UD={standard:{2:{2:3.5}}};
const RELATIONS=["samePlayer","sameTeamSameGame","opponentsSameGame","differentGame"];
// Plausible correlation ranges for relations with no estimate (wide for same player/game, narrow across games).
const UNKNOWN_RANGE={samePlayer:[-0.2,0.8],sameTeamSameGame:[-0.3,0.5],opponentsSameGame:[-0.3,0.5],differentGame:[-0.05,0.05]};

function relation(a,b){
 if(a.playerId&&a.playerId===b.playerId)return "samePlayer";
 if(a.gameId&&a.gameId===b.gameId)return a.team&&a.team===b.team?"sameTeamSameGame":"opponentsSameGame";
 return "differentGame";
}
function restrictions(platform,legs){
 const issues=[];
 if(legs.length<2||legs.length>6)issues.push("size_outside_2_6");
 const players=legs.map(l=>l.playerId);if(new Set(players).size!==players.length)issues.push("same_player_twice");
 const teams=new Set(legs.map(l=>l.team).filter(Boolean));if(teams.size<2)issues.push("needs_two_teams");
 if(!["PrizePicks","Underdog"].includes(platform))issues.push("unsupported_platform");
 return issues;
}
// Multiplier for `correct` hits among `live` non-void legs, or null when not verified.
function multiplier(platform,playType,live,correct,tiers){
 if(live<2)return {value:1,refund:true};
 if(tiers.some(t=>t!=="standard"))return null;
 if(platform==="PrizePicks"){const t=PP[playType]?.[live];return t?{value:t[correct]??0}:null;}
 if(platform==="Underdog"&&playType==="standard"){const t=UD.standard[live];return t?{value:t[correct]??0}:null;}
 return null;
}
// Cholesky of a correlation matrix; returns null when not positive definite.
function cholesky(C){
 const n=C.length,L=Array.from({length:n},()=>new Array(n).fill(0));
 for(let i=0;i<n;i++)for(let j=0;j<=i;j++){let s=C[i][j];for(let k=0;k<j;k++)s-=L[i][k]*L[j][k];
  if(i===j){if(s<=1e-10)return null;L[i][i]=Math.sqrt(s);}else L[i][j]=s/L[j][j];}
 return L;
}
function normInv(p){ // Acklam
 const a=[-39.69683028665376,220.9460984245205,-275.9285104469687,138.357751867269,-30.66479806614716,2.506628277459239],b=[-54.47609879822406,161.5858368580409,-155.6989798598866,66.80131188771972,-13.28068155288572],c=[-0.007784894002430293,-0.3223964580411365,-2.400758277161838,-2.549732539343734,4.374664141464968,2.938163982698783],d=[0.007784695709041462,0.3224671290700398,2.445134137142996,3.754408661907416];
 const q=Math.min(1-1e-12,Math.max(1e-12,p));
 if(q<0.02425){const r=Math.sqrt(-2*Math.log(q));return (((((c[0]*r+c[1])*r+c[2])*r+c[3])*r+c[4])*r+c[5])/((((d[0]*r+d[1])*r+d[2])*r+d[3])*r+1);}
 if(q>1-0.02425){const r=Math.sqrt(-2*Math.log(1-q));return -(((((c[0]*r+c[1])*r+c[2])*r+c[3])*r+c[4])*r+c[5])/((((d[0]*r+d[1])*r+d[2])*r+d[3])*r+1);}
 const r=q-0.5,s=r*r;return (((((a[0]*s+a[1])*s+a[2])*s+a[3])*s+a[4])*s+a[5])*r/(((((b[0]*s+b[1])*s+b[2])*s+b[3])*s+b[4])*s+1);
}
function rng(seed){let s=seed>>>0||1;return ()=>{s^=s<<13;s>>>=0;s^=s>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
function gauss(r){let u=0,v=0;while(!u)u=r();v=r();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);}

/**
 * legs: [{probability (P the chosen side hits, given not void), push (P push/void, default 0), sd (model uncertainty),
 *   playerId, gameId, team, tier, qualified}]
 * correlations: {samePlayer, sameTeamSameGame, opponentsSameGame, differentGame} latent correlations with their
 *   evidence label; missing values are 0 and flagged as assumed.
 */
function evaluateLineup({platform,playType="power",legs,correlations={},sims=20000,uncertaintyDraws=200,seed=20261207}){
 const n=legs?.length??0,issues=restrictions(platform,legs??[]);
 const out={kind:"research_lineup_evaluation_v1",platform,playType,size:n,researchOnly:true,actionable:false,placesEntries:false,restrictions:issues};
 if(issues.length)return {...out,status:"not_permitted_or_unsupported"};
 if(legs.some(l=>!(l.probability>=0&&l.probability<=1)))return {...out,status:"invalid_probability"};
 const C=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?1:(Number(correlations[relation(legs[i],legs[j])])||0)));
 const assumed=RELATIONS.filter(r=>!Number.isFinite(Number(correlations[r]))&&legs.some((a,i)=>legs.some((b,j)=>j>i&&relation(a,b)===r)));
 const L=cholesky(C);if(!L)return {...out,status:"correlation_not_positive_definite"};
 const tiers=legs.map(l=>l.tier??"standard"),push=legs.map(l=>Math.min(0.5,Math.max(0,l.push??0)));
 const r=rng(seed);
 // One simulation pass for given leg probabilities: hit-count distribution and expected multiplier.
 function pass(ps,count){
  const thr=ps.map(p=>normInv(p));let pay=0,payOk=true,allHit=0;const hitDist=new Array(n+1).fill(0);
  for(let s=0;s<count;s++){
   const z=new Array(n).fill(0).map(()=>gauss(r)),x=L.map(row=>row.reduce((t,v,k)=>t+v*z[k],0));
   let live=0,correct=0;
   for(let i=0;i<n;i++){if(r()<push[i])continue;live++;if(x[i]<thr[i])correct++;}
   hitDist[correct]++;if(live===n&&correct===n)allHit++;
   const m=multiplier(platform,playType,live,correct,tiers);if(!m){payOk=false;continue;}pay+=m.value;
  }
  return {expectedMultiplier:payOk?pay/count:null,allHit:allHit/count,hitDist:hitDist.map(k=>k/count)};
 }
 const central=pass(legs.map(l=>l.probability),sims);
 // Uncertainty: resample each leg probability from a normal with its sd (clipped), smaller simulation per draw.
 const evs=[];
 if(central.expectedMultiplier!==null&&legs.some(l=>l.sd>0))for(let d=0;d<uncertaintyDraws;d++){
  const ps=legs.map(l=>Math.min(0.99,Math.max(0.01,l.probability+(l.sd>0?l.sd*gauss(r):0))));
  evs.push(pass(ps,1000).expectedMultiplier-1);
 }
 evs.sort((a,b)=>a-b);
 // Unknown correlations are not assumed to be zero. Each unknown relation is varied over its own plausible range
 // (every combination of low, zero and high), and the headline expected value is the worst case across them.
 let unknownRange=null;
 if(assumed.length&&central.expectedMultiplier!==null){
  const grid=assumed.reduce((acc,k)=>acc.flatMap(c=>[UNKNOWN_RANGE[k][0],0,UNKNOWN_RANGE[k][1]].map(v=>({...c,[k]:v}))),[{}]);
  const evs2=[];for(const combo of grid){const c2={...correlations,...combo};const rho=assumed.length===1?combo[assumed[0]]:combo;
   const C2=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?1:(Number(c2[relation(legs[i],legs[j])])||0)));const L2=cholesky(C2);if(!L2)continue;
   const saveL=L.map(r=>r.slice());for(let i=0;i<n;i++)L[i]=L2[i];const x=pass(legs.map(l=>l.probability),Math.max(4000,Math.floor(sims/4)));for(let i=0;i<n;i++)L[i]=saveL[i];
   evs2.push({rho,ev:x.expectedMultiplier-1});}
  unknownRange={relations:assumed,ranges:Object.fromEntries(assumed.map(k=>[k,UNKNOWN_RANGE[k]])),byCorrelation:evs2,min:Math.min(...evs2.map(x=>x.ev)),max:Math.max(...evs2.map(x=>x.ev))};
 }
 // Sensitivity to calibration error: every leg shrunk toward 50% or shifted down by 2 and 5 points.
 let sensitivity=null;
 if(central.expectedMultiplier!==null){const variants=[["shrink25",p=>0.5+0.75*(p-0.5)],["shrink50",p=>0.5+0.5*(p-0.5)],["minus2pts",p=>p-0.02],["minus5pts",p=>p-0.05]];
  sensitivity=Object.fromEntries(variants.map(([k,f])=>[k,pass(legs.map(l=>Math.min(0.99,Math.max(0.01,f(l.probability)))),Math.max(4000,Math.floor(sims/4))).expectedMultiplier-1]));}
 const allQualified=legs.every(l=>l.qualified===true);
 return {...out,status:"evaluated",
  actionable:false,
  label:allQualified?"Qualified legs, still research only: no entry is placed":"Research only: one or more legs come from unqualified models",
  jointAllHit:central.allHit,independentAllHit:legs.reduce((s,l)=>s*l.probability,1),hitCountDistribution:central.hitDist,
  expectedValue:central.expectedMultiplier===null?null:unknownRange?Math.min(unknownRange.min,central.expectedMultiplier-1):central.expectedMultiplier-1,
  expectedValueBasis:central.expectedMultiplier===null?null:unknownRange?"worst case across plausible correlations for unknown relations":"supplied correlations",
  expectedValueAtZeroUnknownCorrelation:central.expectedMultiplier===null?null:central.expectedMultiplier-1,
  expectedValueInterval90:evs.length>=20?[evs[Math.floor(evs.length*0.05)],evs[Math.floor(evs.length*0.95)]]:null,
  payoutBasis:central.expectedMultiplier===null?"unverified for this platform, size, play type or tier":platform==="PrizePicks"?"PrizePicks published standard "+playType+" reference table":"Underdog 2-pick standard reference",
  correlationsUnknown:assumed,correlationsAssumedZero:[],expectedValueConditional:assumed.length?"interval, sensitivity and hit distribution are conditional on zero correlation for unknown relations; the headline expected value is the worst case across expectedValueAcrossUnknownCorrelation":null,
  expectedValueAcrossUnknownCorrelation:unknownRange,calibrationSensitivity:sensitivity,
  dependenceBounds:summarize(legs.map(l=>({...l,probabilities:{push:l.push??0}}))),
  dataQuality:{pushModeled:legs.some(l=>(l.push??0)>0),uncertaintyModeled:evs.length>0,allLegsQualified:allQualified}};
}

// Research ranking: evaluate every permitted combination of the given legs of a size (bounded) and sort by central EV.
function rankCombinations({platform,playType,legs,size,correlations,limit=10,maxCombos=3000,sims=4000}){
 const out=[],idx=[...Array(size).keys()];let count=0;
 while(count<maxCombos){
  const pick=idx.map(i=>legs[i]);count++;
  if(!restrictions(platform,pick).length){const e=evaluateLineup({platform,playType,legs:pick,correlations,sims,uncertaintyDraws:0});if(e.expectedValue!==null)out.push({legs:pick.map(l=>l.id??l.playerId),expectedValue:e.expectedValue,jointAllHit:e.jointAllHit});}
  let k=size-1;while(k>=0&&idx[k]===legs.length-size+k)k--;if(k<0)break;idx[k]++;for(let j=k+1;j<size;j++)idx[j]=idx[j-1]+1;
 }
 return {researchOnly:true,actionable:false,evaluated:count,top:out.sort((a,b)=>b.expectedValue-a.expectedValue).slice(0,limit)};
}
module.exports={evaluateLineup,rankCombinations,relation,restrictions,multiplier,cholesky,normInv,UD};
