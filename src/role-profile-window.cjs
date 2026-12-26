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
  // Archive-only historical preparation covers the whole verified next-24h
  // window. A gap between games does not narrow it. Live scope stays six hours.
  history[sport]={mode:"archive_only",events:next};
 }
 return {near,history};
}
// A near NBA tipoff should not suppress archive-only preparation for the
// remaining verified next-24h teams. Keep the near/live scope independent;
// the wrapper uses the existing hourly claim and the same bounded scan.
function mixedNBAHistory(events,at,scope=scopes(events,at)){
 const t=typeof at==="number"?at:dt(at),near=scope.history.NBA;
 if(near.mode!=="near_game")return null;
 const future=events.filter(e=>e.sport==="NBA"&&dt(e.observedAt)<=t&&dt(e.startAt)>t+6*H&&dt(e.startAt)<=t+24*H);
 const priorityTeams=[...new Set(near.events.flatMap(e=>e.teams.map(x=>x.code)))];
 if(!future.some(e=>e.teams.some(x=>!priorityTeams.includes(x.code))))return null;
 return {events:[...near.events,...future],priorityTeams,futureGames:future.length};
}
// Later NHL clubs can be prepared from retained receipts even when a game is
// near. Only the future subset can reach the archive-only expansion.
function mixedNHLHistory(events,at,scope=scopes(events,at)){
 const t=typeof at==="number"?at:dt(at),near=scope.history.NHL;
 if(near.mode!=="near_game")return null;
 const future=events.filter(e=>e.sport==="NHL"&&dt(e.observedAt)<=t&&dt(e.startAt)>t+6*H&&dt(e.startAt)<=t+24*H);
 const clubs=new Set(near.events.flatMap(e=>e.teams.map(x=>x.code)));
 return future.some(e=>e.teams.some(x=>!clubs.has(x.code)))?{events:future,futureGames:future.length}:null;
}
// Only the opt-in exact NBA injury feed can run before the near-game window.
// Other provider routes stay disabled when there are no near games.
function propLinePlan(scope,includeInjuries){
 if(scope.near.length)return {};
 return includeInjuries===true&&scope.history.NBA.mode==="archive_only"&&scope.history.NBA.events.length?{earlyNBAInjuriesOnly:true,includeInjuries:true,includeOdds:false,includeShotZones:false}:null;
}
// The identity reader has already verified receipt hashes, clocks and event
// scope. Report counts only, without exposing identity digests or names;
// absence of a current receipt is not evidence of an empty league schedule.
function diagnostics(events,digests,at,scope=scopes(events,at)){
 const t=typeof at==="number"?at:dt(at),bySport={};
 const identityReceiptCount=Array.isArray(digests)?new Set(digests).size:0;
 for(const sport of ["NBA","NHL","NFL"]){
  const verifiedUpcomingGames=events.filter(e=>e.sport===sport&&Number.isFinite(dt(e.startAt))&&dt(e.observedAt)<=t&&dt(e.startAt)>t+900000).length;
  const nearGameEligible=scope.near.filter(e=>e.sport===sport).length;
  const archiveOnlyEligible=scope.history[sport]?.mode==="archive_only"?scope.history[sport].events.length:0;
  bySport[sport]={verifiedUpcomingGames,nearGameEligible,archiveOnlyEligible,outsideCollectionScope:verifiedUpcomingGames-nearGameEligible-archiveOnlyEligible};
 }
 const available=Object.values(bySport).some(s=>s.verifiedUpcomingGames>0);
 const eligible=Object.values(bySport).some(s=>s.nearGameEligible+s.archiveOnlyEligible>0);
 const reason=eligible?"verified_collection_scope_available":available?"verified_games_outside_collection_scope":identityReceiptCount?"no_verified_upcoming_in_current_receipts":"no_current_identity_receipt";
 return {identityReceiptCount,reason,bySport};
}
module.exports={scopes,propLinePlan,diagnostics,mixedNBAHistory,mixedNHLHistory};




