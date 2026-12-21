"use strict";
// V5-only candidates from the actual independently verified final rows already
// read by V5. No reconstructed play-by-play, tracking stats or future lineups.
// All projected distributions are research candidates, not observed outcomes.
const dt=Date.parse,finite=Number.isFinite,DAY=86400000,mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const median=a=>{const b=[...a].sort((x,y)=>x-y),i=Math.floor(b.length/2);return b.length?(b.length%2?b[i]:(b[i-1]+b[i])/2):null;};
const round=x=>finite(x)?Math.round(x*1e5)/1e5:null,clip=(x,a,b)=>Math.max(a,Math.min(b,x));
const {canonicalTeam}=require("./team-identity-registry.cjs");
const units={NBA:new Set(["minutes"]),NFL:new Set(["attempts","carries","targets","fg_att","pat_att"]),NHL:new Set(["ice_minutes","power_play_minutes"])};
const key=(...args)=>JSON.stringify(args);
const valid=(r,g,t=dt(g.asOf))=>r&&r.officialFinal===true&&r.disposition!=="verified_void"&&finite(r.value)&&
 String(r.eventId)!==String(g.eventId)&&dt(r.startAt)<dt(r.availableAt)&&dt(r.availableAt)<=t&&dt(r.startAt)<t;
function prior(g,idx,market=g.market){
 return [...(idx?.get(key(g.sport,market,String(g.playerId)))?.values()??[])].filter(r=>valid(r,g)).sort((a,b)=>dt(b.startAt)-dt(a.startAt)).slice(0,40);
}
function distribution(rows,line,project=r=>r.value,{decay=0,minimum=5}={}){
 if(!finite(line))return null;
 let h=0,l=0,t=0,w=0,w2=0,n=0;
 for(const [i,r] of rows.entries()){
  const x=project(r);if(!finite(x))continue;
  const weight=decay?2**(-i/decay):1;n++;w+=weight;w2+=weight*weight;
  // A scaled continuous value is a model projection, not an observed integer
  // stat. Interpolate its probability mass over adjacent integer outcomes.
  const k=Math.floor(x),f=x-k;
  for(const [z,m] of [[k,weight*(1-f)],[k+1,weight*f]]){
   if(z>line)h+=m;else if(z<line)l+=m;else t+=m;
  }
 }
 if(n<minimum||!(w>0)||!(h+l>0))return null;
 const smooth=2; // symmetric beta prior on decisive outcomes, explicit push rate
 return {higher:(h+smooth/2)/(h+l+smooth),push:t/w,rows:n,effectiveRows:w*w/w2};
}
function profile(g,idx){
 const rs=prior(g,idx).slice(0,20);if(rs.length<5)return null;
 const vs=rs.map(r=>r.value),m=mean(vs),med=median(vs),sd=Math.sqrt(vs.reduce((s,v)=>s+(v-m)**2,0)/Math.max(1,vs.length-1));
 const q=distribution(rs,g.line),near=distribution(rs,g.line-.5),far=distribution(rs,g.line+.5);
 return {rows:rs.length,median:round(med),mean:round(m),standardDeviation:round(sd),medianAbsoluteDeviation:round(median(vs.map(v=>Math.abs(v-med)))),
  observedPushRate:round(q?.push),lineSensitivityHalfPoint:near&&far?round(near.higher-far.higher):null,
  effectiveRows:round(distribution(rs,g.line,undefined,{decay:8})?.effectiveRows),
  lastFinalAvailableAt:rs.reduce((max,r)=>dt(r.availableAt)>dt(max)?r.availableAt:max,rs[0].availableAt)};
}
function observedWorkload(r){
 const w=r?.workload;return w&&units[r.sport]?.has(w.unit)&&finite(w.value)&&w.value>=0?w:null;
}
function workloadProjection(rs,g){
 const team=canonicalTeam(g.sport,g.team);
 if(!team)return null;
 const own=rs.filter(r=>canonicalTeam(g.sport,r.team)===team&&observedWorkload(r)).slice(0,20);
 if(own.length<8)return null;
 const unit=own[0].workload.unit;if(!own.every(r=>r.workload.unit===unit))return null;
 const positive=own.filter(r=>r.workload.value>0);if(positive.length<8)return null;
 // Equal mixture of recent measured workload occasions and the longer median.
 // No game-level roster projection inferred from the player having zero stats.
 const long=median(positive.map(r=>r.workload.value)),recent=median(positive.slice(0,5).map(r=>r.workload.value));
 if(!(long>0&&recent>0))return null;
 const projected=.65*recent+.35*long;
 const rates=positive.map(r=>r.value/r.workload.value),longRate=median(rates);
 const prob=distribution(positive,g.line,r=>{
  const rate=.75*r.value/r.workload.value+.25*longRate;
  return rate*projected;
 },{decay:8,minimum:8});
 return prob?{probability:prob.higher,projected,unit,rows:positive.length}:null;
}
// Historical role-match analogs use the trailing workload available BEFORE
// each analog game, never the analog's realized minutes, attempts or targets.
function roleAnalogs(rs,g){
 const team=canonicalTeam(g.sport,g.team);if(!team)return null;
 const own=rs.filter(r=>canonicalTeam(g.sport,r.team)===team&&observedWorkload(r));if(own.length<15)return null;
 const unit=own[0].workload.unit;if(!own.every(r=>r.workload.unit===unit))return null;
 const role=xs=>{const base=median(xs.slice(0,10).map(r=>r.workload.value)),recent=median(xs.slice(0,3).map(r=>r.workload.value));
  return base>0?recent/base:null;};
 const current=role(own);if(!finite(current))return null;
 const compatible=[],others=[];
 for(let i=0;i<own.length-10;i++){
  const row=own[i],before=dt(row.startAt),old=own.slice(i+1).filter(r=>dt(r.availableAt)<before);
  if(old.length<10)continue;const q=role(old);if(!finite(q))continue;
  (Math.abs(q-current)<=.18?compatible:others).push(row);
 }
 if(compatible.length<5||others.length<5)return null;
 return distribution(compatible,g.line,undefined,{decay:8})?.higher??null;
}
const pos=(sport,p)=>{
 if(typeof p!=="string")return null;const v=p.trim().toUpperCase();
 if(sport==="NBA")return ["PG","SG","SF","PF","C","G","F"].includes(v)?v:null;
 if(sport==="NFL")return ["QB","RB","FB","WR","TE","K","PK","OL","OT","OG","C","DE","DT","LB","CB","S"].includes(v)?v:null;
 if(sport==="NHL")return ["C","L","R","F","D","G"].includes(v)?v:null;
 return null;
};
// Read only the already deduplicated rows. Reuse references rather than clone
// the history; cache exact pregame clocks to bound repeated per-offer scans.
function attach(idx){
 const byOpponent=new Map(),league=new Map();
 for(const games of idx.values())for(const r of games.values()){
  const w=observedWorkload(r),op=r&&canonicalTeam(r.sport,r.opponent),p=r&&pos(r.sport,r.positionV2??r.position);
  if(!r||!w||w.value<=0||!op||!p)continue;
  const l=key(r.sport,r.market,w.unit,p);
  (league.get(l)??league.set(l,[]).get(l)).push(r);
  const k=key(l,op);(byOpponent.get(k)??byOpponent.set(k,[]).get(k)).push(r);
 }
 for(const m of [league,byOpponent])for(const xs of m.values())xs.sort((a,b)=>dt(b.startAt)-dt(a.startAt));
 Object.defineProperty(idx,"opportunity",{value:{byOpponent,league,cache:new Map()},enumerable:false});
 return idx;
}
function positionDefense(g,idx,projected,rs){
 const p=pos(g.sport,g.positionV2??g.position),op=canonicalTeam(g.sport,g.opponent),h=idx?.opportunity;
 if(!p||!op||!h||!projected)return null;
 const l=key(g.sport,g.market,projected.unit,p),k=key(l,op,g.asOf);let ratio=h.cache.get(k);
 if(!h.cache.has(k)){
  const t=dt(g.asOf),from=t-180*DAY;
  const sample=xs=>{const rows=[];for(const r of xs??[]){if(dt(r.startAt)<from)break;if(valid(r,g,t))rows.push(r);if(rows.length>=400)break;}return rows;};
  const a=sample(h.byOpponent.get(key(l,op))),b=sample(h.league.get(l));
  const enough=(x,n,games)=>x.length>=n&&new Set(x.map(r=>r.eventId)).size>=games;
  const rate=x=>x.reduce((s,r)=>s+r.value,0)/x.reduce((s,r)=>s+r.workload.value,0);
  const ref=enough(b,100,20)?rate(b):null;
  ratio=enough(a,30,10)&&ref>0?clip(1+(rate(a)/ref-1)*a.length/(a.length+100),.75,1.25):null;
  if(h.cache.size<10000)h.cache.set(k,ratio);
 }
 if(!finite(ratio))return null;
 // Project the exact line from observed per-opportunity values, not a
 // generic positional penalty or invented matchup stat.
 const wk=rs.filter(r=>observedWorkload(r)?.unit===projected.unit&&r.workload.value>0).slice(0,20);
 return distribution(wk,g.line,r=>r.value/r.workload.value*projected.projected*ratio,{minimum:8,decay:8})?.higher??null;
}
const nbaUsageMarkets=new Set(["points","threePointersMade","pra","pr","pa","turnovers"]),
 nbaPaceMarkets=new Set(["points","rebounds","assists","pra","pr","pa","ra","threePointersMade","turnovers","steals","blocks"]);
function specialist(g,rs,contexts){
 // Force the conservative whole-hour clock for existing memoized contexts,
 // preventing a later within-hour observation from entering an earlier one.
 const cutoff=Math.floor(dt(g.asOf)/3600000)*3600000;
 if(!finite(cutoff))return {};
 const out={},scale=(name,ratio)=>{
  if(!finite(ratio)||ratio<=0)return;
  const r=distribution(rs.slice(0,20),g.line,x=>x.value*clip(1+.5*(ratio-1),.75,1.25),{minimum:8,decay:8});
  if(r)out[name]=r.higher;
 };
 if(g.sport==="NBA"&&contexts?.nba?.features){
  const f=contexts.nba.features(g.playerId,g.opponent,cutoff,cutoff);
  if(nbaPaceMarkets.has(g.market))scale("nbaReconciledPace",f?.paceRatio);
  if(nbaUsageMarkets.has(g.market))scale("nbaReconciledUsageTrend",f?.usageTrend);
  if(g.market==="points"||g.market==="threePointersMade")scale("nbaReconciledZoneEfficiency",f?.zoneEff);
 }
 if(g.sport==="NHL"&&contexts?.nhl?.features){
  const f=contexts.nhl.features(g.playerId,g.opponent,cutoff,cutoff);
  if(["goals","points"].includes(g.market))scale("nhlOpponentTeamSaveRate",f?.goalie);
  if(g.market==="powerPlayPoints")scale("nhlOpponentPowerPlayExposure",f?.oppPenalty);
 }
 return out;
}
function inputs(g,idx,contexts){
 const rs=prior(g,idx),out={};if(rs.length<5)return out;
 const add=(k,v)=>{if(finite(v)&&v>=0&&v<=1)out[k]=v;};
 add("recentWeightedEmpirical",distribution(rs.slice(0,20),g.line,undefined,{decay:8})?.higher);
 // Long-tail dispersion candidate: robust center/scale, winsorizing only
 // the hypothetical estimate (no mutation of observations or grades).
 if(rs.length>=12){
  const long=rs.slice(0,30),v=long.map(r=>r.value),med=median(v),mad=median(v.map(x=>Math.abs(x-med)));
  if(mad>0)add("robustDispersion",distribution(long,g.line,r=>clip(r.value,med-4*mad,med+4*mad),{minimum:12})?.higher);
 }
 const projected=workloadProjection(rs,g);
 if(projected){add("projectedRecordedOpportunity",projected.probability);add("positionSpecificOpportunityDefense",positionDefense(g,idx,projected,rs));}
 add("historicalRoleAnalogs",roleAnalogs(rs,g));
 // Retain actual shot-on-goal opportunity separately from shot attempts or xG.
 if(g.sport==="NHL"&&["goals","points"].includes(g.market)){
  const shot=prior(g,idx,"sog").slice(0,20),byEvent=new Map(shot.map(r=>[String(r.eventId),r.value]));
  const matched=rs.filter(r=>byEvent.has(String(r.eventId))).slice(0,20);
  if(matched.length>=8&&mean(shot.map(r=>r.value))>0){
   const recent=mean(shot.slice(0,5).map(r=>r.value)),long=mean(shot.map(r=>r.value));
   add("nhlObservedShotsTrend",distribution(matched,g.line,r=>r.value*clip(1+.5*(recent/long-1),.75,1.25),{minimum:8,decay:8})?.higher);
  }
 }
 return {...out,...specialist(g,rs,contexts)};
}
module.exports={attach,inputs,profile,prior,distribution,workloadProjection,roleAnalogs};
