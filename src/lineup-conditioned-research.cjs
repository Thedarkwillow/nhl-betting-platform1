"use strict";
// Separate, explicitly uncalibrated challenger. Never mutates incumbent scores.
// Only archived final observations and exact pregame claims enter this model.
const REV="lineup_conditioned_workload_research_v3", dt=Date.parse,H=3600000,D=24*H;
const key=(...x)=>JSON.stringify(x),digest=x=>/^[a-f0-9]{64}$/.test(x??"");
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const validMass=p=>p&&["higher","lower","tie"].every(k=>Number.isFinite(p[k])&&p[k]>=0&&p[k]<=1)&&Math.abs(p.higher+p.lower+p.tie-1)<1e-8;
const unit=(sport,market)=>sport==="NBA"?"minutes":sport==="NHL"?"ice_minutes":market.startsWith("passing_")?"attempts":market.startsWith("rushing_")?"carries":market.startsWith("receiving_")||market==="receptions"?"targets":market.startsWith("fg_")?"fg_att":market.startsWith("pat_")?"pat_att":market==="kicking_points"?"kick_attempts":null;
const canon=t=>({LA:"LAR",JAC:"JAX",WSH:"WAS",AZ:"ARI"}[t]??t);
const team=(s,t)=>s==="NFL"?canon(t):t;
const append=(m,k,v)=>{const a=m.get(k)??[];a.push(v);m.set(k,a);};
function index(rows,at,sport,{qbRows=[],nflDocs=[],nbaHistoryRoles=[],nhlHistoryRoles=[],nflSnapPacket=null,goalieHistory=[]}={}){
 const cutoff=dt(at),exact=new Map(),byPlayer=new Map(),byTeamGame=new Map(),forwardGames=new Map(),forwardAppear=new Map(),appear=new Map(),teamsByPlayer=new Map(),raw=new Map(),qb=new Map();
 for(const r of rows??[]){
  if(r.sport!==sport||r.officialFinal!==true||!Number.isSafeInteger(r.value)||!r.team||!r.opponent||!r.playerId||!r.eventId||
     !(dt(r.startAt)<dt(r.availableAt)&&dt(r.availableAt)<=cutoff))continue;
  if(sport==="NHL"&&r.market==="powerPlayPoints"&&(!(r.workload?.unit==="power_play_minutes")||!digest(r.ppEvidenceDigest)||!Number.isFinite(r.workload.value)||r.workload.value<0||r.workload.value===0&&r.value!==0))continue;
  const x={...r,workload:r.workload??r.lineupWorkload??null,team:team(sport,r.team),opponent:team(sport,r.opponent)},k=key(x.playerId,x.market,x.eventId),old=exact.get(k);
  const sig=v=>key(v.team,v.opponent,v.startAt,v.value,v.workload??null);
  if(!exact.has(k))exact.set(k,x);else if(!old||sig(old)!==sig(x))exact.set(k,null);else if(dt(x.availableAt)<dt(old.availableAt))exact.set(k,x);
 }
 for(const r of exact.values())if(r){
  append(byPlayer,key(r.playerId,r.market,r.team),r);
  if(!(r.workload?.value>0))continue;
  const k=key(r.team,r.eventId),g=byTeamGame.get(k)??new Map();g.set(r.playerId,r.startAt);byTeamGame.set(k,g);
  if(sport==="NHL"&&r.positionV2==="F"){
   const f=forwardGames.get(k)??new Set();f.add(r.playerId);forwardGames.set(k,f);
   const q=forwardAppear.get(key(r.team,r.playerId))??new Map();q.set(r.eventId,r.startAt);forwardAppear.set(key(r.team,r.playerId),q);
  }
  const a=appear.get(key(r.team,r.playerId))??new Map();a.set(r.eventId,r.startAt);appear.set(key(r.team,r.playerId),a);
  const b=teamsByPlayer.get(r.playerId)??new Map();b.set(r.eventId,{team:r.team,startAt:r.startAt});teamsByPlayer.set(r.playerId,b);
 }
 for(const a of byPlayer.values())a.sort((a,b)=>dt(b.startAt)-dt(a.startAt)||String(a.eventId).localeCompare(String(b.eventId)));
 // NFL source: exact completed native game, weekly roster and explicitly measured opportunities.
 const schedule=new Map(qbRows.map(x=>[x.eventId,x]));
 const eastern=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
 const scheduleMatches=(s,r)=>{
  if(!s||s.season!==Number(r.season)||![s.home,s.away].includes(r.team)||![s.home,s.away].includes(r.opponent)||r.team===r.opponent)return false;
  const parts=Object.fromEntries(eastern.formatToParts(new Date(r.startAt)).map(x=>[x.type,x.value]));
  return s.day===parts.year+"-"+parts.month+"-"+parts.day&&s.time===parts.hour+":"+parts.minute;
 };
 if(sport==="NFL")for(const r of exact.values()){
  if(!r||r.market!=="passing_attempts"||r.workload?.unit!=="attempts"||r.value!==r.workload.value||r.value<=0)continue;
  const s=schedule.get(r.eventId);
  if(!scheduleMatches(s,r)||(r.team===s.home?s.homeQB:s.awayQB)!==r.playerId)continue;
  // Exact native starter ID plus positive reconciled final attempts proves
  // actual participation; no weekly roster-status inference is needed.
  qb.set(key(r.eventId,r.team),{id:r.playerId,attempts:r.value});
 }
 for(const item of nflDocs){
  const d=item.doc;if(sport!=="NFL"||!digest(item.digest)||!(dt(d?.observedAt)<=cutoff))continue;
  const games=new Map((d.games??[]).filter(g=>g.completedScoreObserved===true&&dt(g.startAt)<dt(d.observedAt)).map(g=>[g.gameId,g]));
  const roster=new Set((d.rosters??[]).map(p=>key(Number(p.week),canon(p.team),String(p.playerId??p.gsisId))));
  for(const p of d.playerRows??[]){
   const g=games.get(p.gameId),tm=canon(p.team),opp=canon(p.opponent);
   if(!g||p.gameStartAt!==g.startAt||![[canon(g.home),canon(g.away)],[canon(g.away),canon(g.home)]].some(([a,b])=>a===tm&&b===opp)||
      !roster.has(key(Number(g.week),tm,String(p.playerId))))continue;
   const k=key(g.gameId,tm,String(p.playerId));if(raw.has(k))raw.set(k,null);else raw.set(k,p.stats);
  }
  for(const g of games.values()){
   const s=schedule.get(g.gameId);if(!s||s.season!==d.season||s.week!==Number(g.week)||s.home!==canon(g.home)||s.away!==canon(g.away))continue;
   const parts=Object.fromEntries(eastern.formatToParts(new Date(g.startAt)).map(x=>[x.type,x.value]));
   if(s.day!==parts.year+"-"+parts.month+"-"+parts.day||s.time!==parts.hour+":"+parts.minute)continue;
   for(const [tm,id] of [[s.home,s.homeQB],[s.away,s.awayQB]])if(roster.has(key(s.week,tm,id))&&raw.get(key(g.gameId,tm,id))?.attempts>0)
    qb.set(key(g.gameId,tm),{id,attempts:raw.get(key(g.gameId,tm,id)).attempts});
  }
 }
 const nbaRoles=new Map(),nhlRoles=new Map(),nhlUnits=new Map();
 for(const r of nbaHistoryRoles)if(digest(r.digest)&&dt(r.startAt)<dt(r.retainedAt)&&dt(r.retainedAt)<=cutoff&&r.starterIds?.length===5&&new Set(r.starterIds).size===5)nbaRoles.set(key(r.eventId,r.team,r.startAt),r);
 for(const r of nhlHistoryRoles)if(digest(r.digest)&&dt(r.retainedAt)<dt(r.startAt)-900000&&dt(r.startAt)<cutoff&&/^(F[1-4]|D[1-3]|G[12])$/.test(r.role))nhlRoles.set(key(r.eventId,r.team,r.playerId,r.startAt),r);
 for(const r of nhlRoles.values())if(/^[FD]/.test(r.role))append(nhlUnits,key(r.eventId,r.team,r.startAt,r.role),r);
 const goalies=new Map();
 for(const r of goalieHistory)if(digest(r.digest)&&dt(r.startAt)<dt(r.availableAt)&&dt(r.availableAt)<=dt(r.retainedAt)&&dt(r.retainedAt)<=cutoff&&r.started===true){
  const k=key(r.eventId,r.team,r.startAt);goalies.set(k,goalies.has(k)?null:r);
 }
 const nflSnaps=sport==="NFL"?require("./nfl-position-snap-evidence.cjs").build(nflSnapPacket,at,nflDocs).out:new Map();
 return {byPlayer,byTeamGame,forwardGames,forwardAppear,appear,teamsByPlayer,raw,qb,nbaRoles,nhlRoles,nhlUnits,nflSnaps,goalies,sport,at};
}
const known=(x,at)=>x&&digest(x.digest)&&Number.isFinite(dt(x.reportedAt))&&dt(x.reportedAt)<=dt(x.retainedAt)&&dt(x.retainedAt)<=dt(at)&&dt(at)-dt(x.retainedAt)<=12*H;
function currentClaims(o,ctx,at){
 const valid=(ctx??[]).filter(x=>known(x,at)&&x.eventId===o.eventId&&dt(x.startAt)===dt(o.startAt)&&
  [team(o.sport,o.team),team(o.sport,o.opponent)].includes(x.team)&&x.playerId&&["out","doubtful","questionable","available","announced_qb","announced_starter","nba_published_starter","nba_not_listed_starter","nhl_projected_role","projected_goalie","confirmed_goalie"].includes(x.kind));
 const m=new Map();
 for(const x of valid){
  // A secondary confirmed roster entry is not a medical clearance and may
  // not silently overturn a primary adverse status.
  if(x.kind==="available"&&x.source==="PropLine"&&valid.some(y=>y.team===x.team&&y.playerId===x.playerId&&(y.source!=="PropLine"||y.reportScope==="current_team_injury_report"||y.reportScope==="nba_official_game_injury_report")&&["out","doubtful","questionable"].includes(y.kind)))continue;
  const k=key(x.team,x.playerId,["confirmed_goalie","projected_goalie"].includes(x.kind)?"goalie": ["announced_qb","announced_starter","nba_published_starter","nba_not_listed_starter","nhl_projected_role"].includes(x.kind)?"role":"health"),old=m.get(k);
  if(!old||dt(x.reportedAt)>dt(old.reportedAt))m.set(k,x);
  else if(dt(x.reportedAt)===dt(old.reportedAt)&&(x.kind!==old.kind||x.role!==old.role))m.set(k,{...old,kind:"conflict"});
 }
 return [...m.values()];
}
function workloadRows(ix,o){
 const u=unit(o.sport,o.market);if(!u)return [];
 return (ix.byPlayer.get(key(o.playerId,o.market,team(o.sport,o.team)))??[]).filter(r=>r.workload?.unit===u&&Number.isFinite(r.workload.value)&&r.workload.value>0&&r.eventId!==o.eventId);
}
// No invented negative outcomes. Court/ice nonappearance contrast requires
// substantial observed box participation plus bracketing same-team appearances,
// within one short spell with no evidence of a stint on another team. This is
// not proof of the historical injury cause. NFL uses only measured zero workload.
function presence(ix,r,id,tm){
 const a=ix.appear.get(key(tm,id)),g=ix.byTeamGame.get(key(tm,r.eventId));
 if(ix.sport==="NFL"){
  const s=ix.raw.get(key(r.eventId,tm,id));
  if(!s||!["attempts","targets","carries"].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0))return null;
  return s.attempts+s.targets+s.carries>0?1:0;
 }
 if(a?.has(r.eventId))return 1;
 if(!a||!g)return null;
 if(ix.sport==="NBA"&&g.size<8)return null;
 // The legacy NHL skater archive is mainly forwards, not full 18-skater
 // teams. A full twelve verified forward cohort is valid only for a
 // historically verified forward; never infer missing defensemen/goalies.
 if(ix.sport==="NHL"&&g.size<17){
  if(ix.forwardGames.get(key(tm,r.eventId))?.size!==12)return null;
  const f=ix.forwardAppear.get(key(tm,id));
  if(!f||f.size!==a.size)return null;
 }
 const t=dt(r.startAt);let prev=-Infinity,next=Infinity;
 for(const s of a.values()){const z=dt(s);if(z<t)prev=Math.max(prev,z);if(z>t)next=Math.min(next,z);}
 if(!(t-prev<=35*D&&next-t<=35*D))return null;
 if([...(ix.teamsByPlayer.get(id)?.values()??[])].some(x=>x.team!==tm&&dt(x.startAt)>=prev&&dt(x.startAt)<=next))return null;
 return 0;
}
function empirical(rows,line,project){
 const p={higher:1,lower:1,tie:Number.isInteger(line)?.25:0};
 for(const [i,r] of rows.entries()){
  const v=project(r),lo=Math.floor(v),f=v-lo,w=2**(-i/8);
  if(!Number.isFinite(v))return null;
  for(const [x,n] of [[lo,1-f],[lo+1,f]])if(n)p[x>line?"higher":x<line?"lower":"tie"]+=w*n;
 }
 const n=p.higher+p.lower+p.tie;return Object.fromEntries(Object.entries(p).map(([k,v])=>[k,v/n]));
}
function contrast(ix,o,own,claimRows,tm){
 if(!claimRows.length)return null;
 // Joint comparison, never independently add overlapping injury effects.
 const ids=[...new Set(claimRows.map(x=>x.playerId))],withAll=[],withoutAll=[];
 for(const r of own){
  const p=ids.map(id=>presence(ix,r,id,tm));
  if(p.every(x=>x===1))withAll.push(r);else if(p.every(x=>x===0))withoutAll.push(r);
 }
 if(withAll.length<3||withoutAll.length<3)return null;
 const w=withoutAll.length/(withoutAll.length+8),base=mean(withAll.map(r=>r.workload.value)),without=mean(withoutAll.map(r=>r.workload.value));
 // Center relative to the player's recent actual mixture to avoid double
 // counting already-established absence. No injury-specific hand-tuned boost.
 const recent=own.slice(0,20),recentMean=mean(recent.map(r=>r.workload.value));
 const recentRate=recent.reduce((s,r)=>s+r.value,0)/recent.reduce((s,r)=>s+r.workload.value,0);
 const withoutRate=withoutAll.reduce((s,r)=>s+r.value,0)/withoutAll.reduce((s,r)=>s+r.workload.value,0);
 const expected=recentMean+w*(without-recentMean),rateDelta=w*(withoutRate-recentRate);
 return {kind:"joint_observed_workload_contrast",sourceDigests:[...new Set(claimRows.map(x=>x.digest))].sort(),
  withoutGames:withoutAll.length,withGames:withAll.length,withMean:base,withoutMean:without,recentMean,expected,rateDelta,joint:ids.length>1,
  absenceCount:ids.length,historicalCauseVerified:false};
}
function qbProjection(ix,o,own,claims){
 if(o.sport!=="NFL")return null;
 const tm=team(o.sport,o.team),q=claims.filter(x=>x.team===tm&&x.kind==="announced_qb");
 if(new Set(q.map(x=>x.playerId)).size!==1||claims.some(x=>x.team===tm&&x.playerId===q[0]?.playerId&&["out","doubtful","conflict"].includes(x.kind)))return null;
 const id=q[0].playerId,recent=own.slice(0,20),base=mean(recent.map(r=>r.workload.value));
 const same=own.filter(r=>ix.qb.get(key(r.eventId,tm))?.id===id).slice(0,20);
 if(same.length>=3){
  const w=same.length/(same.length+8);
  return {kind:"same_team_announced_qb_cohort",sample:same.length,expected:base+w*(mean(same.map(r=>r.workload.value))-base),base,sourceDigests:[...new Set(q.map(x=>x.digest))]};
 }
 // Receiver share x announced QB's observed starts, not the old QB's volume.
 if(unit(o.sport,o.market)!=="targets")return null;
 const shares=own.flatMap(r=>{const q=ix.qb.get(key(r.eventId,tm));return q&&r.workload.value<=q.attempts?[r.workload.value/q.attempts]:[];}).slice(0,20);
 const attempts=[...ix.qb.values()].filter(q=>q.id===id).map(q=>q.attempts);
 if(shares.length<10||attempts.length<3)return null;
 const w=attempts.length/(attempts.length+8);
 return {kind:"receiver_share_times_announced_qb_attempts",sample:attempts.length,shareSample:shares.length,base,expected:base+w*(mean(shares)*mean(attempts)-base),sourceDigests:[...new Set(q.map(x=>x.digest))]};
}

// Historical role split: NBA exact five starters vs an observed final
// nonstarter; NHL earlier retained PROJECTED unit, not reconstructed actual
// lines. Compare with the same player's other known roles and shrink both
// workload and efficiency toward their own recent observations.
function cohortProjection(own,same,other,kind,ds,extra={}){
 if(same.length<3||other.length<3)return null;
 const recent=own.slice(0,20),base=mean(recent.map(r=>r.workload.value)),w=same.length/(same.length+8);
 const recentRate=recent.reduce((s,r)=>s+r.value,0)/recent.reduce((s,r)=>s+r.workload.value,0);
 const sameRate=same.reduce((s,r)=>s+r.value,0)/same.reduce((s,r)=>s+r.workload.value,0);
 return {kind,sourceDigests:[...new Set(ds)].sort(),matchedGames:same.length,comparisonGames:other.length,expected:base+w*(mean(same.map(r=>r.workload.value))-base),rateDelta:w*(sameRate-recentRate),base,...extra};
}
function positionProjection(ix,o,own,c){
 const tm=team(o.sport,o.team),role=c.find(x=>x.team===tm&&x.playerId===o.playerId&&["nba_published_starter","nba_not_listed_starter","nhl_projected_role"].includes(x.kind));
 if(!role)return null;
 const same=[],other=[],ds=[role.digest],target=role.role;
 for(const r of own){
  let d,actual;
  if(o.sport==="NBA"){d=ix.nbaRoles.get(key(r.eventId,tm,r.startAt));if(d)actual=d.starterIds.includes(r.playerId)?"starter":"nonstarter";}
  else if(o.sport==="NHL"){d=ix.nhlRoles.get(key(r.eventId,tm,r.playerId,r.startAt));actual=d?.role;}
  if(!d||!actual)continue;
  (actual===target?same:other).push(r);ds.push(d.digest);
 }
 return cohortProjection(own,same,other,o.sport==="NBA"?"nba_published_five_historical_starter_split":"nhl_projected_unit_historical_projected_unit_split",ds,{role:target,positiveParticipationVerified:false,projectedRole:o.sport==="NHL"});
}
// All NFL positions use actual observed snaps, including OL, DL, DB, LB,
// kickers and other specialists. Never turn missing rows into zero snaps.
// A low-snap observed game is a conservative analogue, NOT proof of absence.
// Quantile-like thresholds are preregistered challenger heuristics, not fitted
// or validated production weights.
function snapPositionProjection(ix,o,own,c,tm,mode){
 if(o.sport!=="NFL")return null;
 const inputs=c.filter(x=>x.team===tm&&(mode==="out"?x.kind==="out":x.kind==="announced_starter")&&(mode!=="out"||x.playerId!==o.playerId));
 if(!inputs.length)return null;
 const refs=own.filter(r=>tm===team(o.sport,o.team)||r.opponent===tm),ids=[...new Set(inputs.map(x=>x.playerId))];
 const amount=(r,id)=>ix.nflSnaps.get(key(r.eventId,tm,id));
 const thresholds=new Map();
 // Observe the player's primary phase rather than count special-teams snaps
 // as offensive/defensive opportunities. An ambiguous phase is unsupported.
 for(const id of ids){
  const observed=refs.map(r=>amount(r,id)).filter(Boolean);
  if(observed.length<6)continue;
  const phases=["offense","defense","special"].map(k=>({k,total:observed.reduce((s,x)=>s+x[k],0)})).sort((a,b)=>b.total-a.total);
  if(!(phases[0].total>phases[1].total))continue;
  const phase=phases[0].k,n=observed.map(x=>x[phase]).sort((a,b)=>a-b),top=n[Math.floor((n.length-1)*.8)];
  if(top<3)continue;
  const positions=[...new Set(observed.map(x=>x.position))].sort();
  thresholds.set(id,{low:.35*top,high:.65*top,phase,positions});
 }
 const project=(members)=>{
  if(!members.length||members.some(id=>!thresholds.has(id)))return null;
  const low=[],high=[],ds=inputs.filter(x=>members.includes(x.playerId)).map(x=>x.digest);
  for(const r of refs){
   const values=members.map(id=>amount(r,id));if(values.some(x=>!x))continue;
   const levels=values.map((x,i)=>x[thresholds.get(members[i]).phase]);
   if(levels.every((x,i)=>x<=thresholds.get(members[i]).low)){low.push(r);ds.push(...values.map(x=>x.digest));}
   else if(levels.every((x,i)=>x>=thresholds.get(members[i]).high)){high.push(r);ds.push(...values.map(x=>x.digest));}
  }
  return cohortProjection(own,mode==="out"?low:high,mode==="out"?high:low,"nfl_"+(mode==="out"?"reported_out_low_snap_analogue":"announced_role_high_snap_analogue"),ds,{positionGroups:[...new Set(inputs.filter(x=>members.includes(x.playerId)).map(x=>x.position??"unknown"))].sort(),joint:members.length>1,absenceCount:mode==="out"?members.length:0,historicalAbsenceVerified:false});
 };
 const joint=project(ids);if(joint)return {...joint,reportedPlayers:ids.length,supportedPlayers:ids.length,completeGroupCoverage:true};
 // A full lineup rarely has a historical joint high/low contrast. Retain
 // separately supported position/phase groups, without treating unsupported
 // players as absent, averaging rather than adding correlated effects.
 const groups=new Map();
 for(const id of ids){
  const t=thresholds.get(id);if(!t)continue;
  const k=key(t.phase,t.positions),a=groups.get(k)??[];a.push(id);groups.set(k,a);
 }
 const supported=[];
 for(const [g,members] of groups){
  const together=project(members);
  if(together)supported.push({group:g,members,scenarios:[together]});
  else{
   const singles=members.flatMap(id=>{const p=project([id]);return p?[{id,p}]:[];});
   if(singles.length)supported.push({group:g,members:singles.map(x=>x.id),scenarios:singles.map(x=>x.p)});
  }
 }
 if(!supported.length)return null;
 const scenarios=supported.flatMap(g=>g.scenarios),supportedPlayers=supported.reduce((n,g)=>n+g.members.length,0);
 return {kind:"nfl_position_group_snap_analogue",mode,expected:mean(supported.map(g=>mean(g.scenarios.map(s=>s.expected)))),rateDelta:mean(supported.map(g=>mean(g.scenarios.map(s=>s.rateDelta)))),base:scenarios[0].base,
  sourceDigests:[...new Set(scenarios.flatMap(s=>s.sourceDigests))].sort(),positionGroups:[...new Set(scenarios.flatMap(s=>s.positionGroups))].sort(),
  matchedGames:Math.min(...scenarios.map(s=>s.matchedGames)),comparisonGames:Math.min(...scenarios.map(s=>s.comparisonGames)),
  groupCount:supported.length,reportedPlayers:ids.length,supportedPlayers,completeGroupCoverage:supportedPlayers===ids.length,joint:false,historicalAbsenceVerified:false};

}




function nbaUnitProjection(ix,o,own,c){
 if(o.sport!=="NBA")return null;
 const tm=o.team,chosen=c.filter(x=>x.team===tm&&x.kind==="nba_published_starter");
 if(chosen.length!==5||new Set(chosen.map(x=>x.playerId)).size!==5||chosen.some(x=>c.some(y=>y.team===tm&&y.playerId===x.playerId&&["out","doubtful","questionable","conflict"].includes(y.kind))))return null;
 const cur=chosen.map(x=>x.playerId).sort(),ownStarter=chosen.some(x=>x.playerId===o.playerId),same=[],other=[],ds=chosen.map(x=>x.digest),near=[],far=[],nearDs=[...ds];
 // A rotation comparison must distinguish a confirmed nonstarter from a
 // player merely omitted. Never infer the target is available from omission.
 if(!ownStarter&&!c.some(x=>x.team===tm&&x.playerId===o.playerId&&x.kind==="nba_not_listed_starter"))return null;
 for(const r of own){
  const d=ix.nbaRoles.get(key(r.eventId,tm,r.startAt));if(!d||d.starterIds.includes(o.playerId)!==ownStarter)continue;
  const overlap=d.starterIds.filter(id=>cur.includes(id)).length;
  (overlap===5?same:other).push(r);ds.push(d.digest);
  // Match at least four of five current starters; compare at most two.
  // Intermediate overlap is excluded rather than silently called different.
  if(overlap>=4){near.push(r);nearDs.push(d.digest);}
  else if(overlap<=2){far.push(r);nearDs.push(d.digest);}
 }
 const meta={role:ownStarter?"starter":"nonstarter",positiveParticipationVerified:false};
 return cohortProjection(own,same,other,"nba_published_five_joint_lineup_cohort",ds,meta)??
  cohortProjection(own,near,far,"nba_confirmed_rotation_overlap_cohort",nearDs,{...meta,minMatchingStarters:4,maxComparisonOverlap:2,exactStartingFiveRepeated:false});

}

function lineUnitProjection(ix,o,own,c){
 if(o.sport!=="NHL")return null;
 const tm=o.team,role=c.find(x=>x.team===tm&&x.playerId===o.playerId&&x.kind==="nhl_projected_role"&&/^[FD]/.test(x.role??""));
 if(!role)return null;
 const unit=c.filter(x=>x.team===tm&&x.kind==="nhl_projected_role"&&x.role===role.role),n=role.role.startsWith("F")?3:2;
 if(unit.length!==n||new Set(unit.map(x=>x.playerId)).size!==n||unit.some(x=>c.some(y=>y.playerId===x.playerId&&y.team===tm&&["out","doubtful","questionable","conflict"].includes(y.kind))))return null;
 const cur=unit.map(x=>x.playerId).sort().join("|"),same=[],other=[],ds=unit.map(x=>x.digest);
 for(const r of own){
  const prior=ix.nhlRoles.get(key(r.eventId,tm,r.playerId,r.startAt));
  if(!prior||prior.role!==role.role)continue; // compare like role, not a promotion
  const old=ix.nhlUnits.get(key(r.eventId,tm,r.startAt,prior.role))??[];
  if(old.length!==n||new Set(old.map(x=>x.playerId)).size!==n)continue;
  (old.map(x=>x.playerId).sort().join("|")===cur?same:other).push(r);ds.push(...old.map(x=>x.digest));
 }
 return cohortProjection(own,same,other,"nhl_projected_unit_linemate_cohort",ds,{role:role.role,projectedRole:true,actualSharedIceVerified:false});
}

function opposingGoalieProjection(ix,o,own,c){
 if(o.sport!=="NHL"||o.market==="saves")return null;
 const tm=o.opponent,selected=c.filter(x=>x.team===tm&&x.kind==="confirmed_goalie");
 if(new Set(selected.map(x=>x.playerId)).size!==1||c.some(x=>x.team===tm&&x.playerId===selected[0].playerId&&["out","doubtful","questionable","conflict"].includes(x.kind)))return null;
 const same=[],other=[],ds=selected.map(x=>x.digest);
 for(const r of own.filter(r=>r.opponent===tm)){
  const g=ix.goalies.get(key(r.eventId,tm,r.startAt));if(!g)continue;
  (g.playerId===selected[0].playerId?same:other).push(r);ds.push(g.digest);
 }
 return cohortProjection(own,same,other,"nhl_confirmed_opposing_goalie_cohort",ds,{historicalStarterVerified:true,currentStarterConfirmed:true});
}

// Power play: use only official final strength-specific usage and actual
// PP points. Zero-PP games remain in the denominator. Current even-strength
// lines and dressed status never substitute for today's explicit PP unit.
function powerPlayContext(ix,o,c,at,base,flags){
 const tm=team(o.sport,o.team),own=(ix.byPlayer.get(key(o.playerId,o.market,tm))??[]).filter(r=>r.eventId!==o.eventId&&r.workload?.unit==="power_play_minutes"&&Number.isFinite(r.workload.value)&&r.workload.value>=0&&digest(r.ppEvidenceDigest)).slice(0,82),recent=own.slice(0,20);
 if(recent.length<12)return {...flags,status:"insufficient_power_play_workload_history"};
 const neutral=empirical(recent,o.line,r=>r.value),bw=mean(recent.map(r=>r.workload.value)),components=[],scenarios=[];
 const compare=(t,refs)=>{
  const ids=[...new Set(c.filter(x=>x.team===t&&x.kind==="out"&&x.playerId!==o.playerId).map(x=>x.playerId))];if(!ids.length)return;
  const without=[],withAll=[];
  for(const r of refs){const state=ids.map(id=>presence(ix,r,id,t));if(state.every(x=>x===0))without.push(r);else if(state.every(x=>x===1))withAll.push(r);}
  if(without.length<3||withAll.length<3)return;
  const p=empirical(without,o.line,r=>r.value),w=without.length/(without.length+8);
  const probability=Object.fromEntries(["higher","lower","tie"].map(k=>[k,neutral[k]+w*(p[k]-neutral[k])]));
  const expected=bw+w*(mean(without.map(r=>r.workload.value))-bw),sourceDigests=[...new Set([...without,...withAll].map(r=>r.ppEvidenceDigest).concat(c.filter(q=>q.team===t&&ids.includes(q.playerId)).map(q=>q.digest)))].sort();
  const scenario={kind:t===tm?"nhl_pp_joint_teammate_absence":"nhl_pp_joint_opponent_absence",expected,matchedGames:without.length,comparisonGames:withAll.length,sourceDigests,historicalCauseVerified:false};
  scenarios.push(scenario);components.push({kind:scenario.kind,probability});
 };
 compare(tm,own);compare(o.opponent,own.filter(r=>r.opponent===o.opponent));
 const coverage={status:"measured_power_play_workload",n:recent.length,expectedMinutes:scenarios.length?mean(scenarios.map(x=>x.expected)):bw,knownThrough:at,sourceDigests:[...new Set(recent.map(r=>r.ppEvidenceDigest))].sort(),zeroExposureGames:recent.filter(r=>r.workload.value===0).length};
 if(!components.length)return {...flags,status:"no_supported_current_condition",powerPlayWorkload:coverage};
 const keys=["higher","lower","tie"],shifted=Object.fromEntries(keys.map(k=>[k,Math.max(0,base[k]+.5*(mean(components.map(x=>x.probability[k]))-neutral[k]))])),total=keys.reduce((s,k)=>s+shifted[k],0),probability=Object.fromEntries(keys.map(k=>[k,shifted[k]/total]));
 return {...flags,status:"scored",baselineAsOf:o.archivedContextShadow.knownThrough,baseline:base,probability,changed:keys.some(k=>Math.abs(base[k]-probability[k])>1e-8),components,neutralWorkloadDistribution:neutral,powerPlayWorkload:coverage,baselineWorkload:bw,expectedWorkload:coverage.expectedMinutes,injury:scenarios.find(x=>x.kind==="nhl_pp_joint_teammate_absence")??null,opponentInjury:scenarios.find(x=>x.kind==="nhl_pp_joint_opponent_absence")??null,completeInjuryContextVerified:false,playerParticipationVerified:false,currentLineupVerified:false};
}
function evaluate(ix,o,claims,at,{allowEarlierBaseline=false}={}){
 const base=o.archivedContextShadow?.probability,flags={revision:REV,knownThrough:at,researchOnly:true,calibrated:false,approved:false};
 if(o.archivedContextShadow?.status!=="paper_challenger"||!validMass(base)||!(o.archivedContextShadow.knownThrough===at||allowEarlierBaseline&&dt(o.archivedContextShadow.knownThrough)<=dt(at))||!(dt(at)<dt(o.startAt)-900000)||!Number.isFinite(o.line)||!Number.isSafeInteger(o.line*2))return {...flags,status:"no_archived_baseline"};
 const c=currentClaims(o,claims,at),tm=team(o.sport,o.team);
 if(c.some(x=>x.team===tm&&x.playerId===o.playerId&&["out","doubtful","questionable","conflict"].includes(x.kind)))return {...flags,status:"withheld_player_availability"};
 if(o.sport==="NHL"&&o.market==="powerPlayPoints")return powerPlayContext(ix,o,c,at,base,flags);
 const own=workloadRows(ix,o).slice(0,82),recent=own.slice(0,20);if(recent.length<10)return {...flags,status:"insufficient_workload_history"};
 // Do not silently drop an out teammate to make a joint sample appear sufficient.
 const relevant=x=>o.sport!=="NFL"||["QB","RB","FB","WR","TE"].includes(String(x.position??"").toUpperCase());
 const out=c.filter(x=>x.team===tm&&x.playerId!==o.playerId&&x.kind==="out"&&relevant(x));
 const questionable=c.filter(x=>x.team===tm&&x.playerId!==o.playerId&&["doubtful","questionable","conflict"].includes(x.kind));
 const injury=contrast(ix,o,own,out,tm),qb=qbProjection(ix,o,own,c),positionRole=positionProjection(ix,o,own,c),goalieRole=opposingGoalieProjection(ix,o,own,c),lineUnitRole=lineUnitProjection(ix,o,own,c)??nbaUnitProjection(ix,o,own,c);
 const snapOwn=snapPositionProjection(ix,o,own,c,tm,"out"),snapOpponent=snapPositionProjection(ix,o,own,c,team(o.sport,o.opponent),"out"),snapRole=snapPositionProjection(ix,o,own,c,tm,"starter"),snapOpponentRole=snapPositionProjection(ix,o,own,c,team(o.sport,o.opponent),"starter");
 const opponentOut=c.filter(x=>x.team!==tm&&x.kind==="out"&&o.sport!=="NFL");
 const opp=contrast(ix,o,own.filter(r=>r.opponent===team(o.sport,o.opponent)),opponentOut,team(o.sport,o.opponent));
 if(!injury&&!qb&&!opp&&!positionRole&&!snapOwn&&!snapOpponent&&!snapRole&&!snapOpponentRole&&!goalieRole&&!lineUnitRole)return {...flags,status:"no_supported_current_condition",reportedOut:c.filter(x=>x.team===tm&&x.playerId!==o.playerId&&x.kind==="out").length,reportedOpponentOut:c.filter(x=>x.team!==tm&&x.kind==="out").length,questionable:questionable.length};
 const bw=mean(recent.map(r=>r.workload.value)),candidates=[];
 // Independent scenario forecasts are pooled, not added/multiplied. This
 // avoids double-counting an injured QB and announced replacement.
 for(const x of [injury,qb,opp,positionRole,snapOwn,snapOpponent,snapRole,snapOpponentRole,goalieRole,lineUnitRole].filter(Boolean)){
  const expected=x.expected,rateDelta=x.rateDelta??0;
  const probability=empirical(recent,o.line,r=>r.value/r.workload.value*expected+expected*rateDelta);
  if(validMass(probability))candidates.push({kind:x.kind,probability});
 }
 if(!candidates.length)return {...flags,status:"invalid_conditioned_distribution"};
 // Apply only the modeled change relative to the identical no-change
 // empirical distribution. This removes artificial changes caused solely by
 // blending a different estimator with the incumbent.
 const neutral=empirical(recent,o.line,r=>r.value/r.workload.value*bw),keys=["higher","lower","tie"];
 const shifted=Object.fromEntries(keys.map(k=>[k,Math.max(0,base[k]+.5*(mean(candidates.map(x=>x.probability[k]))-neutral[k]))]));
 const total=keys.reduce((s,k)=>s+shifted[k],0);
 const probability=Object.fromEntries(keys.map(k=>[k,shifted[k]/total]));
 return {...flags,status:"scored",baselineAsOf:o.archivedContextShadow.knownThrough,baseline:base,probability,changed:Object.keys(base).some(k=>Math.abs(base[k]-probability[k])>1e-8),
  injury,qb,opponentInjury:opp,positionRole,goalieRole,lineUnitRole,snapOwn,snapOpponent,snapRole,snapOpponentRole,components:candidates,neutralWorkloadDistribution:neutral,reportedOut:c.filter(x=>x.team===tm&&x.playerId!==o.playerId&&x.kind==="out").length,reportedOpponentOut:c.filter(x=>x.team!==tm&&x.kind==="out").length,questionable:questionable.length,
  completeInjuryContextVerified:false,playerParticipationVerified:false,explicitPregameRosterClaim:c.some(x=>x.team===tm&&x.playerId===o.playerId&&x.kind==="available"&&x.positivePregameRosterVerified===true),expectedWorkload:mean([injury,qb,opp,positionRole,snapOwn,snapOpponent,snapRole,snapOpponentRole,goalieRole,lineUnitRole].filter(Boolean).map(x=>x.expected)),baselineWorkload:bw};
}
module.exports={REV,index,evaluate,currentClaims,presence,empirical};

