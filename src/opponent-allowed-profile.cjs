"use strict";
// Opponent-allowed research context (owner request, Dec 13 PT). Display-only: never a model input, never part of
// a frozen model, score or qualification gate. For a market and an opposing team it reports the average per-game
// total of that stat recorded by players facing that team over its last WINDOW official finals known before the
// offer clock (as-of, like history()) and within MAX_AGE_DAYS, so relocated or idle teams drop out, plus the team's rank among teams with enough games (1 = allows the most).
// It is a team-level figure for all opposing players, not a position-specific rating.
const WINDOW=10,MIN_GAMES=5,MAX_AGE_DAYS=270;
const ALIAS={
 NFL:{LA:"LAR",JAC:"JAX",WSH:"WAS",AZ:"ARI",LV:"LV",OAK:"LV",SD:"LAC",STL:"LAR"},
 NHL:{LA:"LAK",NJ:"NJD",SJ:"SJS",TB:"TBL",MON:"MTL",WAS:"WSH",UTAH:"UTA"},
 NBA:{GS:"GSW",NY:"NYK",SA:"SAS",NO:"NOP",PHO:"PHX",UTAH:"UTA",WSH:"WAS",BRK:"BKN",CHO:"CHA"}
};
const canonical=(sport,t)=>typeof t==="string"?(ALIAS[sport]?.[t]??t):null;
const dt=Date.parse;
// past: history(...,{context:true,sport}) rows, already limited to finals available at or before `at`.
function opponentIndex(past,sport,at){
 const t=dt(at),seen=new Set(),games=new Map();
 for(const v of past){
  if(v?.sport!==sport||v.officialFinal!==true||!Number.isSafeInteger(v.value)||v.value<0||!(dt(v.availableAt)<=t)||!(dt(v.startAt)<t)||t-dt(v.startAt)>MAX_AGE_DAYS*86400000)continue;
  const opp=canonical(sport,v.opponent),team=canonical(sport,v.team);
  if(!opp||!team||opp===team)continue;
  const k=JSON.stringify([v.market,v.playerId,v.eventId]);if(seen.has(k))continue;seen.add(k);
  const gk=JSON.stringify([v.market,opp]),m=games.get(gk)??new Map();
  const g=m.get(v.eventId)??{startAt:dt(v.startAt),total:0};g.total+=v.value;m.set(v.eventId,g);games.set(gk,m);
 }
 const byMarket=new Map();
 for(const [gk,m] of games){
  const [market,opp]=JSON.parse(gk),last=[...m.values()].sort((a,b)=>b.startAt-a.startAt).slice(0,WINDOW);
  if(last.length<MIN_GAMES)continue;
  const perGame=last.reduce((s,g)=>s+g.total,0)/last.length;
  if(!byMarket.has(market))byMarket.set(market,[]);
  byMarket.get(market).push({opp,games:last.length,perGame});
 }
 const index=new Map();
 for(const [market,teams] of byMarket){
  teams.sort((a,b)=>b.perGame-a.perGame||a.opp.localeCompare(b.opp));
  teams.forEach((x,i)=>index.set(JSON.stringify([market,x.opp]),{window:WINDOW,games:x.games,perGame:Math.round(x.perGame*10)/10,rank:i+1,teams:teams.length}));
 }
 return {lookup:(market,opponent)=>index.get(JSON.stringify([market,canonical(sport,opponent)]))};
}
function validOpponentProfile(p){
 return !!p&&typeof p==="object"&&!Array.isArray(p)&&Object.keys(p).sort().join(",")==="games,perGame,rank,teams,window"&&p.window===WINDOW&&
  Number.isSafeInteger(p.games)&&p.games>=MIN_GAMES&&p.games<=WINDOW&&Number.isFinite(p.perGame)&&p.perGame>=0&&
  Number.isSafeInteger(p.teams)&&p.teams>=1&&p.teams<=40&&Number.isSafeInteger(p.rank)&&p.rank>=1&&p.rank<=p.teams;
}
module.exports={opponentIndex,validOpponentProfile,canonical,WINDOW,MIN_GAMES};
