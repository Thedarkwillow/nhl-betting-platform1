"use strict";
// V5-only listed positions for official finals and offers. No finals row is changed, so the frozen V1-V4 inputs stay
// identical. Every listing carries the clock at which it was first known; a later listing never enters an earlier offer.
// A player with two different listings known at the same clock and scope has no position. Nothing is inferred from stats.
const {canonicalTeam}=require("./team-identity-registry.cjs");
const dt=Date.parse;
const ROLES={
 NBA:new Set(["PG","SG","SF","PF","C","G","F"]),
 NHL:new Set(["C","L","R","D","G"]),
 NFL:new Set(["QB","RB","FB","WR","TE","K","P","OL","DL","LB","DB"])
};
const NBA_GROUP={PG:"G",SG:"G",G:"G",SF:"F",PF:"F",F:"F",C:"C"},NHL_GROUP={C:"F",L:"F",R:"F",D:"D",G:"G"};
const NAMES={NHL:{LW:"L",RW:"R"},NFL:{PK:"K"}};
// Defense is compared within guard/forward/center and forward/defenseman/goalie groups: listings such as SG and SF or
// L and R differ between sources, and the finer split has too few games per opponent. A combined listing ("G-F")
// counts only when every part is in the same group.
function group(sport,value){
 if(typeof value!=="string"||!ROLES[sport])return null;
 const parts=value.trim().toUpperCase().split(/\s*[-/,]\s*/).filter(Boolean).map(x=>NAMES[sport]?.[x]??x);
 if(!parts.length||parts.some(x=>!ROLES[sport].has(x)))return null;
 const g=new Set(parts.map(x=>sport==="NBA"?NBA_GROUP[x]:sport==="NHL"?NHL_GROUP[x]:x));
 return g.size===1?[...g][0]:null;
}
const weekOf=eventId=>{const m=/^(\d{4})_(\d{2})_/.exec(String(eventId));return m?[Number(m[1]),Number(m[2])]:null;};
const key=(...a)=>JSON.stringify(a);
// listings: {sport,playerId,position,knownAt,[season,week,team]}. Weekly NFL listings apply to that exact week; other
// listings describe the player and apply to every game of the player.
// fallback: the current team-roster listing, used only where the sources above give no single position (kickers, NBA
// players a board lists as "G-F", players no board has listed). referenceRows: official final rows used only to measure
// what a defense allows, never a player's own history. powerPlay: archived official power-play seconds by player and game.
// gameEvidence: {events,facts} for src/v5-game-conditions.cjs. lineMovement: lookup of an offer's opening line.
function build(listings,{fallback=[],referenceRows=[],powerPlay=null,gameEvidence=null,lineMovement=null}={}){
 const weekly=new Map(),recent=new Map(),player=new Map(),roster=new Map(),counts={};
 const put=(m,k,p,at)=>{const xs=m.get(k)??[];const old=xs.find(x=>x.p===p);if(!old)xs.push({p,at});else if(at<old.at)old.at=at;m.set(k,xs);};
 for(const x of listings){
  const p=group(x.sport,x.position),at=dt(x.knownAt);
  if(!p||!Number.isFinite(at)||x.playerId==null)continue;
  counts[x.sport]=(counts[x.sport]??0)+1;
  if(x.sport==="NFL"&&Number.isInteger(x.week)){
   const team=canonicalTeam("NFL",x.team);if(!team)continue;
   put(weekly,key(String(x.playerId),x.season,x.week,team),p,at);
   const k=String(x.playerId),xs=recent.get(k)??[];xs.push({p,at,order:x.season*100+x.week});recent.set(k,xs);
   continue;
  }
  put(player,key(x.sport,String(x.playerId)),p,at);
 }
 for(const x of fallback){const p=group(x.sport,x.position),at=dt(x.knownAt);
  if(!p||!Number.isFinite(at)||x.playerId==null)continue;
  put(roster,key(x.sport,String(x.playerId)),p,at);counts.roster=(counts.roster??0)+1;}
 const rosterOf=(sport,id)=>roster.get(key(sport,String(id)))??[];
 const only=(xs,t)=>{const known=(xs??[]).filter(x=>x.at<=t);return known.length===1?known[0].p:null;};
 const own=r=>{
  if(r.sport==="NFL"){const w=weekOf(r.eventId),team=canonicalTeam("NFL",r.team);
   const xs=w&&team?weekly.get(key(String(r.playerId),w[0],w[1],team)):null;if(xs)return xs;}
  return player.get(key(r.sport,String(r.playerId)))??[];
 };
 return {
  counts,referenceRows,powerPlay,gameEvidence,lineMovement,
  // Position of a past game, as known at clock t.
  ofGame(r,t){
   return only(own(r),t)??only(rosterOf(r.sport,r.playerId),t);
  },
  // Every listing of a past game: an index is built once from these and each offer then checks ofGame at its clock.
  listingsOfGame(r){
   const xs=own(r),seen=new Set(xs.map(x=>x.p));
   return [...xs,...rosterOf(r.sport,r.playerId).filter(x=>!seen.has(x.p))];
  },
  // Position for an upcoming offer, known by its clock: the latest listed NFL week, or the only listing elsewhere.
  ofPlayer(sport,playerId,t){
   if(sport==="NFL"){const xs=(recent.get(String(playerId))??[]).filter(x=>x.at<=t);
    if(xs.length){const last=Math.max(...xs.map(x=>x.order)),ps=new Set(xs.filter(x=>x.order===last).map(x=>x.p));return ps.size===1?[...ps][0]:null;}}
   return only(player.get(key(sport,String(playerId))),t)??only(rosterOf(sport,playerId),t);
  }
 };
}
module.exports={group,build,ROLES};
