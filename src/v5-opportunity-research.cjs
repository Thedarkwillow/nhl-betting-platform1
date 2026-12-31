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
 const q=distribution(rs,g.line),near=distribution(rs,g.line-.5),far=distribution(rs,g.line+.5),lower=distribution(rs,g.line-1),upper=distribution(rs,g.line+1);
 const sorted=[...vs].sort((a,b)=>a-b),quantile=p=>{const i=(sorted.length-1)*p,l=Math.floor(i);return sorted[l]+(i-l)*(sorted[Math.min(l+1,sorted.length-1)]-sorted[l]);};
 return {rows:rs.length,median:round(med),mean:round(m),standardDeviation:round(sd),medianAbsoluteDeviation:round(median(vs.map(v=>Math.abs(v-med)))),
  observedPushRate:round(q?.push),lineSensitivityHalfPoint:near&&far?round(near.higher-far.higher):null,
  lineSensitivityLowerHalfPoint:near&&q?round(near.higher-q.higher):null,
  lineSensitivityHigherHalfPoint:q&&far?round(q.higher-far.higher):null,
  lineSensitivityLowerOnePoint:lower&&q?round(lower.higher-q.higher):null,
  lineSensitivityHigherOnePoint:q&&upper?round(q.higher-upper.higher):null,
  p10:round(quantile(.1)),p25:round(quantile(.25)),p75:round(quantile(.75)),p90:round(quantile(.9)),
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
// Kicking points have two workloads, field goal and extra point attempts, so the single-unit projection above cannot hold
// them. The four counts of a game are separate markets of the same native row: identity, clocks and arithmetic must all
// agree, and a game with a missing or conflicting count is left out, never read as zero.
const KICKS=[["fg_attempts","fg_att"],["fg_made","fg_att"],["pat_attempts","pat_att"],["pat_made","pat_att"]];
const count=x=>Number.isSafeInteger(x)&&x>=0;
function kickingGame(r,idx){
 const x=KICKS.map(([m])=>idx.get(key("NFL",m,String(r.playerId)))?.get(String(r.eventId))??null);
 if(!x.every((q,i)=>q&&q.officialFinal===true&&q.disposition!=="verified_void"&&q.startAt===r.startAt&&q.availableAt===r.availableAt&&
  q.team===r.team&&q.opponent===r.opponent&&q.workload?.unit===KICKS[i][1]&&count(q.value)))return null;
 const [fga,fgm,pata,patm]=x.map(q=>q.value);
 if(x[0].workload.value!==fga||x[1].workload.value!==fga||x[2].workload.value!==pata||x[3].workload.value!==pata||
  fgm>fga||patm>pata||fga+pata===0||r.value!==3*fgm+patm)return null;
 return {r,fga,fgm,pata,patm};
}
const leagueKicks=new WeakMap();
function leagueKickingAverages(g,idx){
 let c=leagueKicks.get(idx);
 if(!c){c={games:[],byClock:new Map()};leagueKicks.set(idx,c);
  for(const [k,m] of idx){const [sport,market]=JSON.parse(k);if(sport==="NFL"&&market==="kicking_points")for(const r of m.values()){const x=r&&kickingGame(r,idx);if(x)c.games.push(x);}}}
 const id=key(g.asOf,String(g.eventId));
 if(!c.byClock.has(id)){const xs=c.games.filter(x=>valid(x.r,g));
  if(c.byClock.size>=5000)c.byClock.clear();
  c.byClock.set(id,xs.length>=100?Object.fromEntries(["fga","fgm","pata","patm"].map(k=>[k,mean(xs.map(x=>x[k]))])):null);}
 return c.byClock.get(id);
}
const poisson=(m,n)=>{const p=[Math.exp(-m)];for(let i=1;i<=n;i++)p[i]=p[i-1]*m/i;return p;};
// Expected attempts of each kind and the share made, both pulled toward the league average (8 games, 20 kicks), then
// 3 x field goals + extra points. A short-term attempt trend was tried and rejected: it was worse in all of 2023-2026.
function kickingProjection(g,idx,rs){
 const team=canonicalTeam("NFL",g.team);if(g.sport!=="NFL"||g.market!=="kicking_points"||!team||!finite(g.line))return null;
 const games=rs.filter(r=>canonicalTeam("NFL",r.team)===team).map(r=>kickingGame(r,idx)).filter(Boolean).slice(0,20);
 if(games.length<8)return null;
 const league=leagueKickingAverages(g,idx);if(!league||!(league.fga>0&&league.pata>0))return null;
 const sum=k=>games.reduce((n,x)=>n+x[k],0),attempts=k=>(sum(k)+8*league[k])/(games.length+8);
 const made=(m,a)=>(sum(m)+20*league[m]/league[a])/(sum(a)+20);
 const fieldGoalAttempts=attempts("fga"),extraPointAttempts=attempts("pata");
 const fg=poisson(fieldGoalAttempts*made("fgm","fga"),12),xp=poisson(extraPointAttempts*made("patm","pata"),16);
 let higher=0,lower=0;
 for(const [i,a] of fg.entries())for(const [j,b] of xp.entries()){const v=3*i+j;if(v>g.line)higher+=a*b;else if(v<g.line)lower+=a*b;}
 return higher+lower>0?{probability:higher/(higher+lower),fieldGoalAttempts,extraPointAttempts,rows:games.length}:null;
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
// positions: optional listed-position evidence (src/v5-player-positions.cjs) with its own first-known clocks. Without it
// a row counts only when the final itself carries a position, as before.
// Read only the already deduplicated rows. Reuse references rather than clone
// the history; cache exact pregame clocks to bound repeated per-offer scans.
function attach(idx,positions=null){
 const byOpponent=new Map(),league=new Map(),teamGames=new Map(),perGame=new Map();
 const push=(m,k,r)=>(m.get(k)??m.set(k,[]).get(k)).push(r);
 for(const games of idx.values())for(const r of games.values()){
  const t=r&&canonicalTeam(r.sport,r.team),opp=r&&canonicalTeam(r.sport,r.opponent);
  if(t&&opp&&t!==opp&&r.officialFinal===true&&r.disposition!=="verified_void"&&dt(r.startAt)<dt(r.availableAt)&&r.eventId!=null){
   const k=key(r.sport,t),m=teamGames.get(k)??new Map(),id=String(r.eventId),old=m.get(id);
   if(!old)m.set(id,{eventId:id,startAt:r.startAt,availableAt:r.availableAt,opponent:opp});
   else if(old.startAt!==r.startAt||old.opponent!==opp)old.conflict=true;
   else if(dt(r.availableAt)<dt(old.availableAt))old.availableAt=r.availableAt;
   teamGames.set(k,m);
  }
  const w=observedWorkload(r),op=opp;
  if(!r||!op)continue;
  sampleRow(r,w,op);
 }
 function sampleRow(r,w,op){
  const own=pos(r.sport,r.positionV2??r.position),groups=positions?positions.listingsOfGame(r).map(x=>x.p):own?[own]:[];
  for(const p of groups){
   // What a position group produced in a whole game, with or without a measured workload.
   if(positions&&(!w||w.value>0)){const g=key(r.sport,r.market,p);push(perGame,g,r);push(perGame,key(g,op),r);}
   if(!w||w.value<=0)continue;
   const l=key(r.sport,r.market,w.unit,p);
   push(league,l,r);push(byOpponent,key(l,op),r);
  }
 }
 // Reference finals fill only games the main history lacks for that player and market.
 for(const r of positions?.referenceRows??[]){
  const op=canonicalTeam(r.sport,r.opponent);
  if(op&&!idx.get(key(r.sport,r.market,String(r.playerId)))?.has(String(r.eventId)))sampleRow(r,observedWorkload(r),op);
 }
 for(const m of [league,byOpponent,perGame])for(const xs of m.values())xs.sort((a,b)=>dt(b.startAt)-dt(a.startAt));
 const schedules=new Map();
 for(const [k,m] of teamGames)schedules.set(k,[...m.values()].filter(x=>!x.conflict).sort((a,b)=>dt(b.startAt)-dt(a.startAt)));
 // Rest, travel, teammates out, spread, total, weather and officials (src/v5-game-conditions.cjs), when evidence is given.
 const conditions=positions?.gameEvidence?require("./v5-game-conditions.cjs").build(idx,positions.gameEvidence):null;
 Object.defineProperty(idx,"opportunity",{value:{conditions,byOpponent,league,perGame,schedules,positions,cache:new Map()},enumerable:false});
 return idx;
}
const SELF_WORKLOAD=new Set(["passing_attempts","rushing_attempts","receiving_targets","fg_attempts","pat_attempts"]);
function positionDefense(g,idx,projected,rs){
 const h=idx?.opportunity,at=dt(g.asOf),op=canonicalTeam(g.sport,g.opponent);
 const p=h?.positions?h.positions.ofPlayer(g.sport,g.playerId,at):pos(g.sport,g.positionV2??g.position);
 // A market that is its own workload (carries, targets, attempts) has the same per-opportunity rate against everyone.
 if(!p||!op||!h||!projected||SELF_WORKLOAD.has(g.market))return null;
 const l=key(g.sport,g.market,projected.unit,p),k=key(l,op,g.asOf);let ratio=h.cache.get(k);
 if(!h.cache.has(k)){
  const t=dt(g.asOf),from=t-180*DAY;
  // A listing first known after the offer does not place its game in this group.
  const listed=r=>!h.positions||h.positions.ofGame(r,t)===p;
  const sample=(xs,most)=>{const rows=[];for(const r of xs??[]){if(dt(r.startAt)<from)break;if(valid(r,g,t)&&listed(r))rows.push(r);if(rows.length>=most)break;}return rows;};
  // 400 NHL forward rows are only about 17 games, below the 20-game reference minimum.
  const a=sample(h.byOpponent.get(key(l,op)),400),b=sample(h.league.get(l),2000);
  const enough=(x,n,games)=>x.length>=n&&new Set(x.map(r=>r.eventId)).size>=games;
  const rate=x=>x.reduce((s,r)=>s+r.value,0)/x.reduce((s,r)=>s+r.workload.value,0);
  const ref=enough(b,100,20)?rate(b):null;
  // One quarterback, kicker or goalie plays per side, so the minimum is games, not rows; the 100-row shrinkage is unchanged.
  ratio=enough(a,["QB","K"].includes(p)||g.sport==="NHL"&&p==="G"?10:30,10)&&ref>0?clip(1+(rate(a)/ref-1)*a.length/(a.length+100),.75,1.25):null;
  if(h.cache.size<10000)h.cache.set(k,ratio);
 }
 if(!finite(ratio))return null;
 // Project the exact line from observed per-opportunity values, not a
 // generic positional penalty or invented matchup stat.
 const wk=rs.filter(r=>observedWorkload(r)?.unit===projected.unit&&r.workload.value>0).slice(0,20);
 return distribution(wk,g.line,r=>r.value/r.workload.value*projected.projected*ratio,{minimum:8,decay:8})?.higher??null;
}
// Positive evidence only: a recorded same-team completed game within
// the short-rest threshold. Never label missing history as long rest;
// the comparator is the player's unconditioned prior distribution.
function shortRest(g,idx,rs){
 const team=canonicalTeam(g.sport,g.team),schedule=idx?.opportunity?.schedules.get(key(g.sport,team));
 const maxHours=g.sport==="NFL"?120:["NBA","NHL"].includes(g.sport)?30:null;
 const cutoff=dt(g.asOf),start=dt(g.startAt);
 if(!team||!schedule||!maxHours||!finite(cutoff)||!finite(start)||cutoff>start)return null;
 const previous=(r,clock)=>{
  const at=dt(r.startAt);if(!finite(at)||!finite(clock))return false;
  let lo=0,hi=schedule.length;while(lo<hi){const i=(lo+hi)>>1;if(dt(schedule[i].startAt)>=at)lo=i+1;else hi=i;}
  for(let i=lo;i<schedule.length;i++){const e=schedule[i];
   const then=dt(e.startAt),hours=(at-then)/3600000;
   if(hours<=0||String(e.eventId)===String(r.eventId)||dt(e.availableAt)>clock)continue;
   if(hours>maxHours)return false;
   return true;
  }
  return false;
 };
 if(!previous(g,cutoff))return null;
 const own=rs.filter(r=>canonicalTeam(g.sport,r.team)===team);
 const analogs=own.filter(r=>previous(r,dt(r.startAt))).slice(0,20);
 if(own.length<10||analogs.length<5)return null;
 const base=distribution(own.slice(0,30),g.line,undefined,{minimum:10,decay:8}),conditioned=distribution(analogs,g.line,undefined,{minimum:5,decay:8});
 return base&&conditioned?base.higher+(conditioned.higher-base.higher)*analogs.length/(analogs.length+8):null;
}
const nbaUsageMarkets=new Set(["points","threePointersMade","pra","pr","pa","turnovers"]),
 nbaPaceMarkets=new Set(["points","rebounds","assists","pra","pr","pa","ra","threePointersMade","turnovers","steals","blocks"]);
const nhlPowerPlayMarkets=new Set(["goals","assists","points","sog","powerPlayPoints"]);
// Recent official power-play time against the player's own longer average, current team only. Power-play time belongs to
// the game, not to a market, so every market's history and the archived game summaries (positions.powerPlay) count. A
// game without a verified split is left out, never read as zero; a player with almost no power-play time has no trend.
function powerPlayGames(g,idx,rs,cutoff){
 const team=canonicalTeam("NHL",g.team),games=new Map();if(!team)return [];
 const add=(r,pp,availableAt)=>{const id=String(r.eventId);
  if(finite(pp)&&!games.has(id)&&id!==String(g.eventId)&&canonicalTeam("NHL",r.team)===team&&dt(r.startAt)<dt(availableAt)&&dt(availableAt)<=cutoff&&dt(r.startAt)<cutoff)games.set(id,{at:dt(r.startAt),pp});};
 for(const xs of [rs,...[...nhlPowerPlayMarkets].filter(m=>m!==g.market).map(m=>prior(g,idx,m))])for(const r of xs)if(r.special)add(r,r.special.pp,r.special.availableAt);
 for(const r of idx?.opportunity?.positions?.powerPlay?.get(String(g.playerId))??[])add(r,r.pp,r.availableAt);
 return [...games.values()].sort((a,b)=>b.at-a.at).slice(0,20).map(x=>x.pp);
}
function powerPlayTrend(g,idx,rs,cutoff,why={}){
 const pp=powerPlayGames(g,idx,rs,cutoff);
 if(pp.length<10){why.reason=canonicalTeam("NHL",g.team)?"fewer_than_10_team_games":"team_unknown";return null;}
 const long=mean(pp);
 if(long<30){why.reason="no_power_play_role";return null;}
 return mean(pp.slice(0,5))/long;
}
// Why an NHL offer has no power-play trend, as a fixed reason (counts only). "no_power_play_role" is a known answer:
// ten or more verified games averaging under 30 seconds. Null when the market does not use it or it is present.
function powerPlayReason(g,idx){
 if(g.sport!=="NHL"||!nhlPowerPlayMarkets.has(g.market))return null;
 const rs=prior(g,idx),why={},hour=Math.floor(dt(g.asOf)/3600000)*3600000;
 if(powerPlayTrend(g,idx,rs,hour,why)===null)return why.reason;
 return rs.length<8?"fewer_than_8_prior_games":null;
}
function specialist(g,rs,contexts,idx){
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
 if(g.sport==="NHL"&&nhlPowerPlayMarkets.has(g.market))scale("nhlPowerPlayWorkloadTrend",powerPlayTrend(g,idx,rs,cutoff));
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
 add("kickingRecordedOpportunity",kickingProjection(g,idx,rs)?.probability);
 add("positionGameDefense",positionGameDefense(g,idx,rs));
 add("historicalRoleAnalogs",roleAnalogs(rs,g));
 add("historicalRecordedShortRest",shortRest(g,idx,rs));
 // Retain actual shot-on-goal opportunity separately from shot attempts or xG.
 if(g.sport==="NHL"&&["goals","points"].includes(g.market)){
  const shot=prior(g,idx,"sog").slice(0,20),byEvent=new Map(shot.map(r=>[String(r.eventId),r.value]));
  const matched=rs.filter(r=>byEvent.has(String(r.eventId))).slice(0,20);
  if(matched.length>=8&&mean(shot.map(r=>r.value))>0){
   const recent=mean(shot.slice(0,5).map(r=>r.value)),long=mean(shot.map(r=>r.value));
   add("nhlObservedShotsTrend",distribution(matched,g.line,r=>r.value*clip(1+.5*(recent/long-1),.75,1.25),{minimum:8,decay:8})?.higher);
  }
 }
 for(const [name,x] of Object.entries(conditionsOf(g,idx,contexts,rs).ratios))add(CONDITION[name],distribution(rs.slice(0,20),g.line,r=>r.value*x,{minimum:5,decay:8})?.higher);
 // Half of the move since the line opened, as a share of the opening line. A line that never moved adds nothing.
 const move=idx?.opportunity?.positions?.lineMovement?.(g);
 if(move&&move.moved!==0&&move.open>0)add("lineMovement",distribution(rs.slice(0,20),g.line,r=>r.value*clip(1+.5*move.moved/move.open,.75,1.25),{minimum:5,decay:8})?.higher);
 return {...out,...specialist(g,rs,contexts,idx)};
}
const CONDITION={restSchedule:"gameRestSchedule",travel:"gameTravel",teammatesOut:"gameTeammatesOut",gameSpread:"gameSpread",gameTotal:"gameTotal",gameWeather:"gameWeather",officials:"gameOfficials",shortLastGame:"afterShortLastGame"};
// buckets: every condition known for the offer; ratios: those whose measured effect has enough games behind it.
function conditionsOf(g,idx,contexts,rs=prior(g,idx)){
 const c=idx?.opportunity?.conditions;if(!c)return {ratios:{},buckets:{}};
 const report=(contexts?.availability??contexts?.nbaAvailability)?.(g)?.availabilityIds?.teammatesOut;
 return c.forOffer(g,rs,Array.isArray(report)?report:null);
}
// Same-event pair dependence from exact prior co-observations. Separate
// from individual ranking; no change to any prop probability or lineup rule.
function pairDependence(a,b,idx){
 if(a.sport!==b.sport||a.platform!==b.platform||a.tier!==b.tier||String(a.eventId)!==String(b.eventId)||String(a.playerId)===String(b.playerId)||
 !finite(a.line)||!finite(b.line)||a.startAt!==b.startAt)return null;
 const clock=dt(a.asOf)<=dt(b.asOf)?a.asOf:b.asOf;
 if(!(dt(clock)<dt(a.startAt)))return null;
 const ta=canonicalTeam(a.sport,a.team),tb=canonicalTeam(b.sport,b.team);
 if(!ta||!tb)return null;
 const own=(g,t)=>prior({...g,asOf:clock},idx).filter(r=>canonicalTeam(g.sport,r.team)===t);
 const rb=new Map(own(b,tb).map(r=>[String(r.eventId),r]));
 const counts=[0,0,0,0];
 for(const r of own(a,ta)){const q=rb.get(String(r.eventId));if(!q||q.startAt!==r.startAt||r.value===a.line||q.value===b.line)continue;
  counts[(r.value>a.line?2:0)+(q.value>b.line?1:0)]++;}
 const n=counts.reduce((x,y)=>x+y,0);if(n<12)return null;
 const pa=(counts[2]+counts[3]+1)/(n+2),pb=(counts[1]+counts[3]+1)/(n+2);
 const independent=[(1-pa)*(1-pb),(1-pa)*pb,pa*(1-pb),pa*pb],joint=counts.map((v,i)=>(v+12*independent[i])/(n+12));
 return {n,independent,joint};
}
// Deterministic bounded prospective-clock research on held-out graded rows;
// compare all four decisive Higher/Lower combinations on exactly the same
// pairs. Public output is aggregated only. No rank/selection or payout claim.
function correlationReport(rows,idx){
 const groups=new Map(),out={researchOnly:true,approved:false,pairBudgetPerGame:48,minPriorPairs:12,bySport:{}};
 for(const r of rows){const g=r.g;if(!g||![0,1].includes(r.y)||!finite(g.line)||!(dt(g.asOf)<dt(g.startAt)))continue;
  const k=key(g.sport,g.platform,g.tier,String(g.eventId)),group=groups.get(k)??new Map(),id=key(String(g.playerId),g.market);
  const old=group.get(id);if(!old||dt(g.asOf)<dt(old.g.asOf)||(g.asOf===old.g.asOf&&g.line<old.g.line))group.set(id,r);
  groups.set(k,group);
 }
 for(const [k,group] of groups){
  const [sport,platform,tier]=JSON.parse(k),scope=key(sport,platform,tier),sum=out.bySport[scope]??={games:0,examined:0,matched:0,priorPairs:0,independentBrierSum:0,jointBrierSum:0};
  const rs=[...group.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([,r])=>r);
  let examined=0,matched=0;
  // Round-robin over offsets instead of exhausting the first player's pairs.
  for(let offset=1;offset<rs.length&&examined<48;offset++)for(let i=0;i+offset<rs.length&&examined<48;i++){
   const a=rs[i],b=rs[i+offset];if(String(a.g.playerId)===String(b.g.playerId))continue;
   examined++;const p=pairDependence(a.g,b.g,idx);if(!p)continue;
   matched++;sum.priorPairs+=p.n;
   const actual=2*a.y+b.y;
   for(let j=0;j<4;j++){const y=Number(j===actual);sum.independentBrierSum+=(p.independent[j]-y)**2/4;sum.jointBrierSum+=(p.joint[j]-y)**2/4;}
  }
  sum.examined+=examined;sum.matched+=matched;if(matched)sum.games++;
 }
 for(const x of Object.values(out.bySport)){x.meanPriorPairs=x.matched?x.priorPairs/x.matched:null;x.independentBrier=x.matched?x.independentBrierSum/x.matched:null;x.jointBrier=x.matched?x.jointBrierSum/x.matched:null;x.brierDelta=x.matched?x.jointBrier-x.independentBrier:null;delete x.independentBrierSum;delete x.jointBrierSum;delete x.priorPairs;}
 return out;
}
// Whole-game production the opponent allows to the position group, against the league. Unlike the per-opportunity ratio
// above it also covers markets that are their own workload (carries, targets, attempts), markets without a measured
// workload and players with a short measured history. Separate factor, weight 0 until validated.
function positionGameDefense(g,idx,rs,why={}){
 const h=idx?.opportunity,t=dt(g.asOf),op=canonicalTeam(g.sport,g.opponent);if(!h?.positions||!op)return null;
 const p=h.positions.ofPlayer(g.sport,g.playerId,t);if(!p){why.reason="position_not_listed";return null;}
 const l=key(g.sport,g.market,p),k=key("game",l,op,g.asOf);let ratio=h.cache.get(k);
 if(!h.cache.has(k)){
  const from=t-180*DAY;
  // Newest complete team games; the one still being filled when the limit is reached is not added.
  const games=(xs,most)=>{const m=new Map();for(const r of xs??[]){if(dt(r.startAt)<from)break;if(!valid(r,g,t)||h.positions.ofGame(r,t)!==p)continue;
   const id=key(String(r.eventId),r.team);if(!m.has(id)&&m.size>=most)continue;m.set(id,(m.get(id)??0)+r.value);if(m.size>=most&&dt(r.startAt)<m.last)break;m.last=dt(r.startAt);}
   return [...m.values()];};
  const a=games(h.perGame.get(key(l,op)),30),b=games(h.perGame.get(l),400);
  const ref=b.length>=40?mean(b):null;
  ratio=a.length>=10&&ref>0?clip(1+(mean(a)/ref-1)*a.length/(a.length+10),.75,1.25):null;
  if(h.cache.size<10000)h.cache.set(k,ratio);
 }
 if(!finite(ratio)){why.reason="fewer_than_10_opponent_games_for_position";return null;}
 return distribution(rs.slice(0,20),g.line,r=>r.value*ratio,{minimum:5,decay:8})?.higher??null;
}
// Why an offer has no position defense, as a fixed reason (counts only).
function positionDefenseReason(g,idx){
 const rs=prior(g,idx);if(rs.length<5)return "fewer_than_5_prior_games";
 const why={};if(positionDefense(g,idx,workloadProjection(rs,g),rs)!==null||positionGameDefense(g,idx,rs,why)!==null)return null;
 return why.reason??"other";
}
module.exports={conditionsOf,nhlPowerPlayMarkets,powerPlayReason,positionDefenseReason,attach,inputs,profile,prior,distribution,workloadProjection,kickingProjection,roleAnalogs,shortRest,pairDependence,correlationReport};
