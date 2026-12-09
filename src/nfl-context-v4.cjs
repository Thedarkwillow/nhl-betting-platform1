"use strict";
// NFL context for challenger v4 from nflverse snap counts (public release files): offensive snap share by player and
// game. Only games that started before the target are used; for live forecasts a game counts only once 36 hours have
// passed after its start (snap counts are published after games). Observed: snap percentages.
//  - snapTrend: last-3 offensive snap share / last-10 share (role change), neutral 1 when fewer than 4 games.
const dt=Date.parse,finite=Number.isFinite,mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
function buildNflContext(snapRows,rosterRows){
 const gsis=new Map();for(const r of rosterRows)if(r.pfr_id&&r.gsis_id)gsis.set(r.pfr_id,r.gsis_id);
 const start=new Map();// game_id -> start ms (from the id's season/week is not enough; use the supplied map)
 const by=new Map();
 for(const s of snapRows){const id=gsis.get(s.pfr_player_id),p=Number(s.offense_pct);if(!id||!finite(p))continue;(by.get(id)??by.set(id,[]).get(id)).push({game:s.game_id,pct:p});}
 return {players:by.size,features(playerId,t,asOf,startOf){
  const h=(by.get(String(playerId))??[]).map(x=>({...x,t:startOf(x.game)})).filter(x=>finite(x.t)&&x.t<t&&(asOf===null||x.t+36*3600000<=asOf)).sort((a,b)=>a.t-b.t);
  if(h.length<4)return {snapTrend:null};const l10=mean(h.slice(-10).map(x=>x.pct)),l3=mean(h.slice(-3).map(x=>x.pct));
  return {snapTrend:l10>0.05?l3/l10:null};}};
}
module.exports={buildNflContext};
