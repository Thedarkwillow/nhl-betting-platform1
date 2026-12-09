"use strict";
// NHL context for challenger v4 from official finals (goals, shots on goal) and the official special-teams splits
// attached to them (even-strength, power-play and short-handed ice time). Only games that started before the target
// (and, for live forecasts, became available by the forecast clock) are used. Starting goalies are not known before
// games from any source we hold, so goaltending is the opponent's team save percentage (observed, derived).
//  - goalie: (1 - opponent save% over its last 10 games, shrunk with 300 shots to the league) / (1 - league save%);
//  - power play: the player's share of his ice time on the power play (last 10 games) and the opponent's penalty
//    exposure (power-play minutes its opponents received, last 10 games) relative to the league.
const {canonicalTeam}=require("./team-identity-registry.cjs");
const dt=Date.parse,finite=Number.isFinite,DAY=86400000;
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
function buildNhlContext(finals){
 const ev=new Map();// eventId -> {t,avail,teams:{team:{goals,sog,pp}}}
 const player=new Map();// playerId -> [{t,avail,pp,toi}]
 for(const v of finals){if(v.sport!=="NHL"||v.officialFinal!==true||!["goals","sog"].includes(v.market))continue;
  const tm=canonicalTeam("NHL",v.team),op=canonicalTeam("NHL",v.opponent);if(!tm||!op||!Number.isSafeInteger(v.value))continue;
  const e=ev.get(v.eventId)??ev.set(v.eventId,{t:dt(v.startAt),avail:dt(v.availableAt),teams:{},opp:{}}).get(v.eventId);e.opp[tm]=op;
  const s=e.teams[tm]??(e.teams[tm]={goals:0,sog:0,pp:0,seen:new Set()});const k=v.market+"|"+v.playerId;if(s.seen.has(k))continue;s.seen.add(k);
  s[v.market==="goals"?"goals":"sog"]+=v.value;
  if(v.market==="sog"&&v.special&&finite(v.special.pp)){s.pp=Math.max(s.pp,v.special.pp);const w=v.workload?.value;
   (player.get(String(v.playerId))??player.set(String(v.playerId),[]).get(String(v.playerId))).push({t:dt(v.startAt),avail:Math.max(dt(v.availableAt),dt(v.special.availableAt)||0),pp:v.special.pp,toi:finite(w)?w:null});}}
 const games=[...ev.values()].filter(e=>finite(e.t)).sort((a,b)=>a.t-b.t);
 // Per team, the games it defended: shots and goals against, power-play minutes its opponent received.
 const def=new Map();
 for(const e of games)for(const [tm,op] of Object.entries(e.opp)){const s=e.teams[tm];if(!s)continue;(def.get(op)??def.set(op,[]).get(op)).push({t:e.t,avail:e.avail,ga:s.goals,sa:s.sog,ppAgainst:s.pp});}
 for(const a of player.values())a.sort((x,y)=>x.t-y.t);
 const ok=(x,t,asOf)=>x.t<t&&(asOf===null||x.avail<=asOf);
 const leagueCache=new Map();
 const league=(t,asOf)=>{const k=Math.floor(t/DAY)+"|"+(asOf===null?"":Math.floor(asOf/3600000));if(leagueCache.has(k))return leagueCache.get(k);
  let ga=0,sa=0,pp=[];for(const a of def.values())for(const x of a)if(ok(x,t,asOf)&&x.t>=t-120*DAY){ga+=x.ga;sa+=x.sa;if(x.ppAgainst>0)pp.push(x.ppAgainst);}
  const r=sa>=3000?{sv:1-ga/sa,pp:mean(pp)}:null;leagueCache.set(k,r);return r;};
 const memo=new Map();
 function features(playerId,opponent,t,asOf=null){
  const key=playerId+"|"+opponent+"|"+Math.floor(t/3600000)+"|"+(asOf===null?"":Math.floor(asOf/3600000));if(memo.has(key))return memo.get(key);
  const out={goalie:null,ppShare:null,oppPenalty:null},lg=league(t,asOf),o=canonicalTeam("NHL",opponent);
  if(lg&&o){const d=(def.get(o)??[]).filter(x=>ok(x,t,asOf)).slice(-10);
   if(d.length>=5){const ga=d.reduce((s,x)=>s+x.ga,0),sa=d.reduce((s,x)=>s+x.sa,0),sv=(sa-ga+300*lg.sv)/(sa+300);out.goalie=(1-sv)/(1-lg.sv);
    const pp=d.map(x=>x.ppAgainst).filter(x=>x>0);if(pp.length>=5&&lg.pp>0)out.oppPenalty=mean(pp)/lg.pp;}}
  const h=(player.get(String(playerId))??[]).filter(x=>ok(x,t,asOf)).slice(-10);
  if(h.length>=5){const toi=h.map(x=>x.toi).filter(finite);if(toi.length>=5&&mean(toi)>0)out.ppShare=mean(h.map(x=>x.pp))/mean(toi);}
  memo.set(key,out);return out;}
 return {features,games:games.length,gamesWithSplits:games.filter(e=>Object.values(e.teams).some(s=>s.pp>0)).length};
}
module.exports={buildNhlContext};
