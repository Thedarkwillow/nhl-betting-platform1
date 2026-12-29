"use strict";
// Recent complete official box/PBP game sample, not full-season standings.
// This separate research arm is never accepted by the frozen Standard scorer.
const {scaleMass}=require("./morning-prop-market-history.cjs");
const REV="nhl_reconciled_game_team_matchup_shadow_v1",SCOPE="complete_reconciled_non_shootout_game_sample",dt=Date.parse;
const count=x=>Number.isSafeInteger(x)&&x>=0,hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const sum=(a,f)=>a.reduce((n,r)=>n+f(r),0),bounded=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
function gameTotals(g){
 // Team-only goals/SOG need exact final/PBP totals, not shot coordinates or
 // attribution of a blocked attempt. Keep all roster/score/shot checks and
 // exclude shootouts from this existing non-shootout research arm.
 if(g.kind!=="nhl_official_shot_quality_research_v1"||g.shootout===true||![g.boxDigest,g.pbpDigest,g.ppDigest].every(hash)||!Array.isArray(g.teams)||g.teams.length!==2||
    !Array.isArray(g.roster)||g.roster.length!==36||new Set(g.roster.map(p=>p.id)).size!==36||
    new Set(g.teams.map(t=>t.id)).size!==2||g.roster.some(p=>!g.teams.some(t=>t.id===p.team)))return null;
 const teams=[];
 for(const t of g.teams){
  const rows=g.roster.filter(p=>p.team===t.id);
  if(rows.length!==18||!count(t.goals)||rows.some(p=>!count(p.sog)||!count(p.goals)||p.sog!==p.actualSog||p.goals!==p.actualGoals||p.goals>p.sog))return null;
  const goals=sum(rows,p=>p.goals),sog=sum(rows,p=>p.sog);
  if(goals!==t.goals||goals>sog)return null;
  teams.push({teamId:t.id,goals,sog});
 }
 return {eventId:g.eventId,teams};
}
function validate(games,sources){
 if(games===undefined)return; // legacy verified profiles remain readable
 if(!Array.isArray(games)||!Array.isArray(sources))throw Error("shot_profile_team_matchup_contract");
 const byId=new Map(sources.map(s=>[s.eventId,s])),seen=new Set();
 for(const g of games){
  const s=byId.get(g?.eventId);
  if(!s||seen.has(g.eventId)||!Array.isArray(g.teams)||g.teams.length!==2||
     new Set(g.teams.map(t=>t.teamId)).size!==2||
     g.teams.some(t=>!s.teams.includes(t.teamId)||![t.goals,t.sog].every(count)||t.goals>t.sog))
   throw Error("shot_profile_team_matchup_game");
  seen.add(g.eventId);
 }
}
function prepare(packet,at,history,events,reason=()=>{}){
 const miss=k=>{reason(k);return null;};
 if(!packet||!hash(packet.digest)||packet.researchOnly!==true||packet.modelApproved!==false||
    !(dt(packet.asOf)<=dt(packet.availableAt)&&dt(packet.availableAt)<dt(at))||
    dt(at)-dt(packet.availableAt)>24*3600000||!Array.isArray(packet.teamMatchupGames)||!Array.isArray(packet.sources))return ()=>miss("packet_contract_unverified");
 validate(packet.teamMatchupGames,packet.sources);
 const sources=new Map(packet.sources.map(s=>[s.eventId,s])),clubs=new Map(packet.teams.map(t=>[t.team,t.teamId]));
 const games=packet.teamMatchupGames.filter(g=>{const s=sources.get(g.eventId);return dt(s.startAt)<dt(s.availableAt)&&dt(s.availableAt)<dt(packet.asOf)&&dt(at)-dt(s.startAt)<=45*86400000;});
 const sides=games.flatMap(g=>g.teams.map(t=>({...t,eventId:g.eventId,opponent:g.teams.find(v=>v.teamId!==t.teamId)})));
 const index=new Map();
 for(const h of history){
  if(h.sport!=="NHL"||!["goals","sog"].includes(h.market)||h.officialFinal!==true||!count(h.value)||!(dt(h.startAt)<dt(h.availableAt)&&dt(h.availableAt)<=dt(at)))continue;
  const k=JSON.stringify([String(h.playerId),h.market]),m=index.get(k)??new Map(),id=String(h.eventId),old=m.get(id);
  if(!m.has(id))m.set(id,h);
  else if(!old||old.value!==h.value||dt(old.startAt)!==dt(h.startAt))m.set(id,null);
  index.set(k,m);
 }
 return o=>{
  if(o.sport!=="NHL"||o.period!=="full_game"||!["goals","sog"].includes(o.market)||o.team===o.opponent||
    !Number.isFinite(o.line)||o.line<0||!(dt(o.startAt)>dt(at)+900000))return miss("offer_scope_or_clock_unverified");
  const own=clubs.get(o.team),opp=clubs.get(o.opponent);if(!own||!opp||own===opp)return miss("team_unmatched");
  const relevant=events.filter(e=>e.sport==="NHL"&&String(e.eventId)===String(o.eventId)&&dt(e.observedAt)<=dt(at));
  if(!relevant.length||relevant.some(e=>dt(e.startAt)!==dt(o.startAt)||e.teams?.length!==2||
    !e.teams.some(t=>t.code===o.team)||!e.teams.some(t=>t.code===o.opponent)||
    !Array.isArray(e.identityProofs)||new Set(e.identityProofs).size<2||!e.identityProofs.every(hash)||
    (e.roster??[]).filter(p=>String(p.playerId)===String(o.playerId)).length!==1||
    !(e.roster??[]).some(p=>String(p.playerId)===String(o.playerId)&&p.team===o.team)))return miss("event_roster_unverified");
  const v=o.market,ownRows=sides.filter(t=>t.teamId===own&&t.eventId!==o.eventId),oppRows=sides.filter(t=>t.teamId===opp&&t.eventId!==o.eventId);
  const ref=sides.filter(t=>t.teamId!==own&&t.teamId!==opp&&t.opponent.teamId!==own&&t.opponent.teamId!==opp&&t.eventId!==o.eventId),referenceGames=new Set(ref.map(t=>t.eventId)).size;
  if(ownRows.length<5)return miss("own_sample_insufficient");
  if(oppRows.length<5)return miss("opponent_sample_insufficient");
  if(referenceGames<20)return miss("reference_sample_insufficient");
  const offense=sum(ownRows,t=>t[v])/ownRows.length,defense=sum(oppRows,t=>t.opponent[v])/oppRows.length,league=sum(ref,t=>t[v])/ref.length;
  if(![offense,defense,league].every(Number.isFinite)||league<=0)return miss("rates_unverified");
  const prior=[...(index.get(JSON.stringify([String(o.playerId),v]))?.values()??[])].filter(h=>h&&String(h.eventId)!==String(o.eventId))
      .sort((a,b)=>dt(b.startAt)-dt(a.startAt)).slice(0,20);
  if(prior.length<7)return miss("player_sample_insufficient");
  const factor=bounded(1+.18*(offense/league-1)+.32*(defense/league-1),.92,1.08);
  return {revision:REV,scope:SCOPE,knownThrough:packet.availableAt,packet:packet.digest,researchOnly:true,approved:false,
   ownGames:ownRows.length,opponentGames:oppRows.length,referenceGames,modelGames:prior.length,
   team:{offense,defense,reference:league},scale:factor,probability:scaleMass(prior,o.line,factor)};
 };
}
module.exports={REV,SCOPE,gameTotals,validate,prepare};
