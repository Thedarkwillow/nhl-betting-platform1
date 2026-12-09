"use strict";
// NBA context for challenger v4, built from reconciled ESPN game documents (nba_espn_reconciled_game_v1: ESPN box
// values reconciled to the official NBA box; coordinate shot zones only when the frame was verified).
// Every quantity at time t uses only games that started before t (and, for live forecasts, documents observed by the
// forecast clock). Observed: attempts, makes and zones by player and team, starters, minutes. Derived: usage, pace.
const {canonicalTeam}=require("./team-identity-registry.cjs");
const dt=Date.parse,finite=Number.isFinite,DAY=86400000,Z=5;
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
function buildNbaContext(docs){
 const games=docs.filter(d=>d?.kind==="nba_espn_reconciled_game_v1"&&Array.isArray(d.players)&&d.teams?.home&&d.teams?.away)
  .map(d=>({id:String(d.gameId),t:dt(d.startAt),seen:dt(d.observedAt),home:canonicalTeam("NBA",d.teams.home.team),away:canonicalTeam("NBA",d.teams.away.team),
   teams:{[canonicalTeam("NBA",d.teams.home.team)]:d.teams.home,[canonicalTeam("NBA",d.teams.away.team)]:d.teams.away},pace:d.derived?.pace??null,
   players:d.players.map(p=>({...p,team:canonicalTeam("NBA",p.team)}))})).filter(g=>finite(g.t)).sort((a,b)=>a.t-b.t);
 const byPlayer=new Map(),byTeam=new Map();
 for(const g of games){for(const p of g.players)(byPlayer.get(p.playerId)??byPlayer.set(p.playerId,[]).get(p.playerId)).push({g,p});
  for(const tm of [g.home,g.away])(byTeam.get(tm)??byTeam.set(tm,[]).get(tm)).push(g);}
 const ok=(g,t,asOf)=>g.t<t&&(asOf===null||g.seen<=asOf);
 // League zone FG% and attempt mix over the 120 days before t.
 const league=(t,asOf)=>{const att=Array(Z).fill(0),made=Array(Z).fill(0);let pace=[];
  for(let i=games.length-1;i>=0;i--){const g=games[i];if(g.t<t-120*DAY)break;if(!ok(g,t,asOf))continue;if(finite(g.pace))pace.push(g.pace);
   for(const tm of [g.home,g.away]){const z=g.teams[tm]?.zones;if(!z)continue;z.forEach((c,k)=>{att[k]+=c[0];made[k]+=c[1];});}}
  const A=att.reduce((a,b)=>a+b,0);return A>=2000?{eff:made.map((m,k)=>att[k]?m/att[k]:0),mix:att.map(a=>a/A),pace:mean(pace)}:null;};
 const cache=new Map();const leagueAt=(t,asOf)=>{const k=Math.floor(t/DAY)+"|"+(asOf===null?"":Math.floor(asOf/3600000));if(!cache.has(k))cache.set(k,league(t,asOf));return cache.get(k);};
 // What an opponent allowed by zone in its last 20 games (opponents' shooting), shrunk toward the league with 100
 // pseudo-attempts per zone (efficiency) and 300 pseudo-attempts overall (mix).
 function oppDefense(opp,t,asOf,lg){const gs=(byTeam.get(opp)??[]).filter(g=>ok(g,t,asOf)).slice(-20);if(gs.length<5)return null;
  const att=Array(Z).fill(0),made=Array(Z).fill(0),pace=[];
  for(const g of gs){const shooter=g.home===opp?g.away:g.home,z=g.teams[shooter]?.zones;if(finite(g.pace))pace.push(g.pace);if(!z)continue;z.forEach((c,k)=>{att[k]+=c[0];made[k]+=c[1];});}
  const A=att.reduce((a,b)=>a+b,0);if(A<300)return null;
  return {eff:made.map((m,k)=>(m+100*lg.eff[k])/(att[k]+100)),mix:att.map((a,k)=>(a+300*lg.mix[k])/(A+300)),pace:mean(pace)};}
 // Player context at t: zone profile, usage trend, starter status trend, minutes.
 function player(playerId,t,asOf){const hs=(byPlayer.get(String(playerId))??[]).filter(x=>ok(x.g,t,asOf));if(hs.length<5)return null;
  const last=hs.slice(-15),za=Array(Z).fill(0);let zs=0;for(const {p} of last)if(p.zones){p.zones.forEach((c,k)=>{za[k]+=c[0];});zs++;}
  const shots=za.reduce((a,b)=>a+b,0),u=hs.slice(-20).map(x=>x.p.derived?.usage).filter(finite);
  const st=hs.slice(-10).map(x=>x.p.starter?1:0);
  return {share:shots>=30&&zs>=5?za.map(a=>a/shots):null,usageRecent:mean(u.slice(-5)),usageLong:mean(u),starterLast:st[st.length-1],starterRate:mean(st),team:hs[hs.length-1].p.team,games:hs.length};}
 // Features in ratio form (1 = neutral); null when evidence is missing.
 const memo=new Map();
 function features(playerId,opponent,t,asOf=null){
  const mk=playerId+"|"+opponent+"|"+Math.floor(t/3600000)+"|"+(asOf===null?"":Math.floor(asOf/3600000));if(memo.has(mk))return memo.get(mk);
  const r=features0(playerId,opponent,t,asOf);memo.set(mk,r);return r;}
 function features0(playerId,opponent,t,asOf){
  const lg=leagueAt(t,asOf);if(!lg)return null;const p=player(playerId,t,asOf),o=canonicalTeam("NBA",opponent),d=o?oppDefense(o,t,asOf,lg):null;
  const out={zoneEff:null,zoneFreq:null,usageTrend:null,starterShift:null,paceRatio:null};
  if(p?.share&&d){const num=p.share.reduce((s,w,k)=>s+w*d.eff[k],0),den=p.share.reduce((s,w,k)=>s+w*lg.eff[k],0),fn=p.share.reduce((s,w,k)=>s+w*d.mix[k],0),fd=p.share.reduce((s,w,k)=>s+w*lg.mix[k],0);
   if(den>0&&fd>0){out.zoneEff=num/den;out.zoneFreq=fn/fd;}}
  if(p&&finite(p.usageRecent)&&p.usageLong>0)out.usageTrend=p.usageRecent/p.usageLong;
  if(p)out.starterShift=p.starterLast-p.starterRate;
  if(p&&d&&finite(d.pace)&&lg.pace>0){const own=(byTeam.get(p.team)??[]).filter(g=>ok(g,t,asOf)).slice(-10).map(g=>g.pace).filter(finite);if(own.length>=5)out.paceRatio=(mean(own)+d.pace)/(2*lg.pace);}
  return out;}
 return {features,games:games.length,zoneGames:games.filter(g=>g.teams[g.home]?.zones).length};
}
module.exports={buildNbaContext};
