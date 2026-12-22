"use strict";
// Identity packets already verify event and roster provenance. Near-game
// collection remains six hours; historical-only prewarming admits the next
// slate window within 24h without pretending a future game is imminent.
const dt=Date.parse,H=3600000;
function scopes(events,at){
 const t=typeof at==="number"?at:dt(at);
 if(!Number.isFinite(t))throw Error("profile_scope_clock");
 const verified=events.filter(e=>Number.isFinite(dt(e.startAt))&&dt(e.observedAt)<=t&&dt(e.startAt)>t+900000);
 const near=verified.filter(e=>dt(e.startAt)<=t+6*H);
 const history={};
 for(const sport of ["NBA","NHL"]){
  const live=near.filter(e=>e.sport===sport);
  if(live.length){history[sport]={mode:"near_game",events:live};continue;}
  const next=verified.filter(e=>e.sport===sport&&dt(e.startAt)<=t+24*H).sort((a,b)=>dt(a.startAt)-dt(b.startAt));
  const cut=next.length?Math.min(t+24*H,dt(next[0].startAt)+6*H):t;
  history[sport]={mode:"archive_only",events:next.filter(e=>dt(e.startAt)<=cut)};
 }
 return {near,history};
}
// Only the opt-in exact NBA injury feed can run before the near-game window.
// Other provider routes stay disabled when there are no near games.
function propLinePlan(scope,includeInjuries){
 if(scope.near.length)return {};
 return includeInjuries===true&&scope.history.NBA.mode==="archive_only"&&scope.history.NBA.events.length?{earlyNBAInjuriesOnly:true,includeInjuries:true,includeOdds:false,includeShotZones:false}:null;
}
module.exports={scopes,propLinePlan};
