"use strict";
// League of Legends kill forecasts for exact listed games of a series, from gol.gg player match lists (owner-reported permission,
// 2026-12-07). The series model is the Dota 2 one (src/esports-dota-forecast.cjs, fixed settings, not tuned on LoL): a weighted
// player average shrunk to the league, spread and between-game correlation measured on earlier games only.
// gol.gg gives a day and a game id but no team or series, so games are put into series here: same day, and the same two groups of
// winners and losers (at least 3 known players shared on each side). Game number is game-id order inside that series.
// No opponent, champion, patch or role adjustment is used.
const F=require("./esports-dota-forecast.cjs");
const dt=Date.parse,MIN_SIDE=3,finite=Number.isFinite;
const shared=(a,b)=>{let n=0;for(const x of a)if(b.has(x))n++;return n;};
const sameTeams=(g,h)=>shared(g.win,h.win)>=MIN_SIDE&&shared(g.loss,h.loss)>=MIN_SIDE||shared(g.win,h.loss)>=MIN_SIDE&&shared(g.loss,h.win)>=MIN_SIDE;
// One row per player and game: {player,matchId,seriesId,mapNo,t,kills}. Later documents never replace an earlier row.
function gameRows(docs){
 const games=new Map(),seen=new Set(),conflicts=new Set();
 for(const d of docs){if(d?.kind!=="golgg_lol_player_matchlist_v1"||!Number.isSafeInteger(d.playerId)||!Array.isArray(d.rows))continue;
  for(const r of d.rows){if(!Number.isSafeInteger(r?.gameId)||!/^\d{4}-\d{2}-\d{2}$/.test(r.date??"")||!Number.isSafeInteger(r.kills)||r.kills<0||!["win","loss"].includes(r.result))continue;
   const k=d.playerId+"|"+r.gameId;if(seen.has(k))continue;seen.add(k);
   const g=games.get(r.gameId)??games.set(r.gameId,{id:r.gameId,date:r.date,win:new Set(),loss:new Set(),rows:[]}).get(r.gameId);
   if(g.date!==r.date){conflicts.add(r.gameId);continue;}g[r.result].add(d.playerId);g.rows.push({player:d.playerId,kills:r.kills});}}
 for(const id of conflicts)games.delete(id);
 const days=new Map();for(const g of games.values())(days.get(g.date)??days.set(g.date,[]).get(g.date)).push(g);
 const out=[];let series=0;
 for(const day of [...days.keys()].sort()){const open=[];
  for(const g of days.get(day).sort((x,y)=>x.id-y.id)){
   let s=open.find(o=>sameTeams(o.last,g));if(!s){s={id:++series,n:0};open.push(s);}s.n++;s.last=g;
   for(const r of g.rows)out.push({player:r.player,matchId:g.id,seriesId:s.id,mapNo:s.n,t:dt(day+"T00:00:00Z"),kills:r.kills});}}
 return {rows:out,games:games.size,series,conflictingGames:conflicts.size};
}
const fit=rows=>F.fit(rows,"kills");
const r4=x=>Math.round(x*1e4)/1e4,pack=f=>f&&{mean:r4(f.mean),pHigher:r4(f.pHigher),pLower:r4(f.pLower),pPush:r4(f.pPush)};
// Same shape as the other PrizePicks title forecasts, so the shared scorer reads it. null when there is too little history.
function forecast(fitted,player,{maps,line,beforeMs}){
 if(!fitted)return null;const m=F.forecast(fitted,player,{maps,line,beforeMs});if(!m)return null;
 const last=(fitted.players.get(player)??[]).filter(r=>r.t<beforeMs).at(-1);
 return {status:"forecast",priorMaps:m.priorMaps,lastGameDay:new Date(last.t).toISOString().slice(0,10),model:pack(m),recentAverage:pack(F.forecast(fitted,player,{maps,line,beforeMs,useSimple:true})),
  historicalFrequency:F.historicalFrequency(fitted,player,{maps,line,beforeMs})};
}
// Chronological check on games 1+2 of past series: spread settings come from the first part, every player average from earlier
// days only. The line is a stand-in (recent average rounded down plus a half), not an offered line.
function backtest(rows,{warmShare=0.6}={}){
 const by=new Map();for(const r of rows)if(r.mapNo<=2){const k=r.player+"|"+r.seriesId;(by.get(k)??by.set(k,[]).get(k)).push(r);}
 const targets=[...by.values()].filter(x=>x.length===2).sort((a,b)=>a[0].t-b[0].t),start=targets[Math.floor(targets.length*warmShare)]?.[0]?.t;
 if(!finite(start))return {status:"insufficient_series",targets:targets.length};
 const early=F.fit(rows.filter(r=>r.t<start),"kills"),all=F.fit(rows,"kills");if(!early||!all)return {status:"insufficient_history"};
 const f={...early,players:all.players},acc={model:{n:0,brier:0,err:0},recentAverage:{n:0,brier:0,err:0}};let higher=0;const series=new Set();
 for(const pair of targets){const {player,t}=pair[0];if(t<start)continue;const list=(all.players.get(player)??[]).filter(r=>r.t<t);if(list.length<5)continue;
  const last=list.slice(-10),line=Math.floor(2*last.reduce((s,r)=>s+r.kills,0)/last.length)+0.5,y=pair[0].kills+pair[1].kills,o=y>line?1:0;
  const opt={maps:[1,2],line,beforeMs:t},x={model:F.forecast(f,player,opt),recentAverage:F.forecast(f,player,{...opt,useSimple:true})};if(!x.model)continue;
  higher+=o;series.add(pair[0].seriesId);for(const k in acc){const a=acc[k],p=x[k].pHigher/(x[k].pHigher+x[k].pLower);a.n++;a.brier+=(p-o)**2;a.err+=Math.abs(y-x[k].mean);}}
 const n=acc.model.n;if(!n)return {status:"no_eligible_targets"};
 return {status:"ok",line:"proxy_recent_average",from:new Date(start).toISOString().slice(0,10),playerSeries:n,series:series.size,higherRate:r4(higher/n),rho:r4(early.rho),dispersion:r4(early.disp),
  ...Object.fromEntries(Object.entries(acc).map(([k,a])=>[k,{brier:r4(a.brier/a.n),mae:r4(a.err/a.n)}]))};
}
module.exports={gameRows,fit,forecast,backtest};
