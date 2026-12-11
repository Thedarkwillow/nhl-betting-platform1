"use strict";
// Call of Duty original-offer binding, pregame forecasts and independent grading (pure functions; RP-ESPORTS-PERMITTED-SITES-77,
// RP-ESPORTS-KILL-MODELS-82). PrizePicks partner COD offers ("MAPS 1-3 Kills" and other exact map scopes) are bound to
// BreakingPoint (owner-reported full permission, 2026-12-07) players and matches without guessing:
//  - candidate BreakingPoint matches start within 90 minutes of the offer's event start;
//  - each partner player name must equal exactly one rostered BreakingPoint player tag (normalized, no fuzzy matching) of a
//    candidate match, on one of its two teams;
//  - exactly one candidate match may hold the partner game's players (at least 3, and at least half of the distinct names);
//  - every partner team label must map to one BreakingPoint side, and the two labels to different sides.
// Forecasts reuse the published COD kill model (src/esports-kill-model.cjs: per-mode weighted rate shrunk to the league,
// opponent allowance, negative binomial with dispersion from earlier residuals) with history strictly before the clock.
// Map modes come from the match's own published picks, or from at least five recent completed matches that all share the
// same opening modes; otherwise the offer is not forecast. Grading uses the BreakingPoint match's own per-map rows: only
// the listed maps, never series totals; a player absent from a listed map or an unplayed listed map is void.
const KM=require("./esports-kill-model.cjs");
const dt=Date.parse,DAY=86400000;
const norm=s=>String(s??"").normalize("NFKD").replace(/[̀-ͯ]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const sameMaps=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>x===b[i]);

// Supported partner rows: kills on an explicit contiguous map scope, with a numeric line and an event start.
function supportedOffers(rows){
 const c={rows:rows.length,unsupportedScope:0,noLine:0,noStart:0,supported:0},out=[];
 for(const r of rows??[]){
  if(r?.stat!=="kills"||!Array.isArray(r.maps)||!r.maps.length||r.maps.some(m=>!Number.isSafeInteger(m)||m<1||m>7)){c.unsupportedScope++;continue;}
  if(!Number.isFinite(r.line)){c.noLine++;continue;}
  if(!Number.isFinite(dt(r.eventStartsAt))){c.noStart++;continue;}
  c.supported++;out.push(r);
 }
 return {counts:c,offers:out};
}
// Roster changes for one match: official roster players whose most recent archived row was for another team (transfers or
// substitutes), and recent-row players of either team missing from the official roster. Counts only.
function rosterChanges(page){
 if(!page?.officialRoster)return null;const m=page.match,official=rosterOf(page),ids=new Set(official.map(p=>p.playerId)),last=new Map();
 for(const r of page.rows??[]){const p=last.get(r.playerId);if(!p||(dt(r.matchDatetime)||0)>=(dt(p.matchDatetime)||0))last.set(r.playerId,r);}
 let movedIn=0,noRecentRows=0,departed=0;
 for(const p of official){const r=last.get(p.playerId);if(!r)noRecentRows++;else if(r.teamId!==p.side)movedIn++;}
 for(const r of last.values())if((r.teamId===m.team1Id||r.teamId===m.team2Id)&&!ids.has(r.playerId))departed++;
 return {officialPlayers:official.length,movedIn,noRecentRows,departed};
}
// Current roster of an upcoming BreakingPoint match from its page rows (each rostered player's recent maps). A player's
// side is the team of that player's most recent row, kept only when it is one of the match's two teams.
// When the match's official roster (BreakingPoint teams.fetchBothTeamsPlayersForMatch) is present it is authoritative: only
// its players bind, on their listed side; players who appear only in recent rows (former or substitute players) do not.
function rosterOf(page){
 const m=page?.match;
 if(page?.officialRoster){const out=[];for(const [side,list] of [[m?.team1Id,page.officialRoster.team1],[m?.team2Id,page.officialRoster.team2]])
  for(const p of list??[])if(Number.isSafeInteger(p?.id)&&typeof p.tag==="string"&&p.tag.trim())out.push({playerId:p.id,tag:p.tag,key:norm(p.tag),side,role:p.role??null});
  return out;}
 const last=new Map();
 for(const r of page?.rows??[]){const p=last.get(r.playerId);if(!p||(dt(r.matchDatetime)||0)>=(dt(p.matchDatetime)||0))last.set(r.playerId,r);}
 const out=[];for(const r of last.values()){const side=r.teamId===m?.team1Id||r.teamId===m?.team2Id?r.teamId:null;out.push({playerId:r.playerId,tag:r.playerTag,key:norm(r.playerTag),side});}
 return out;
}
// Bind one partner game (all its offers) to at most one BreakingPoint match. pages: Map matchId -> parsed match page.
function bindGame(offers,candidates,pages){
 const names=[...new Set(offers.map(o=>norm(o.player)).filter(Boolean))];
 const fits=[];
 for(const c of candidates){
  const roster=rosterOf(pages.get(c.matchId));const hit=new Map();let ambiguous=0;
  for(const n of names){const h=roster.filter(p=>p.key===n&&p.side!==null);if(h.length===1)hit.set(n,h[0]);else if(h.length>1)ambiguous++;}
  fits.push({c,hit,ambiguous});
 }
 const good=fits.filter(f=>f.hit.size>=3&&f.hit.size*2>=names.length);
 // Counts-only evidence for an unbound game: candidates, best exact-name hits, roster size and sided roster size.
 if(!good.length)return {status:candidates.length?"no_roster_match":"no_event_within_90_minutes",names:names.length,candidates:candidates.length,
  bestHits:Math.max(0,...fits.map(f=>f.hit.size)),rosterSizes:candidates.map(c=>rosterOf(pages.get(c.matchId)).filter(p=>p.side!==null).length)};
 if(good.length>1)return {status:"ambiguous_event",names:names.length};
 const f=good[0],labelSide=new Map();
 for(const o of offers){const h=f.hit.get(norm(o.player)),l=norm(o.team);if(!h||!l)continue;(labelSide.get(l)??labelSide.set(l,new Set()).get(l)).add(h.side);}
 for(const s of labelSide.values())if(s.size!==1)return {status:"team_side_conflict",names:names.length};
 const sides=[...labelSide.values()].map(s=>[...s][0]);if(new Set(sides).size!==sides.length)return {status:"team_side_conflict",names:names.length};
 return {status:"bound",match:f.c,hit:f.hit,ambiguousNames:f.ambiguous,names:names.length,matchedNames:f.hit.size};
}
// Bucketed minutes from a start to the nearest listed match (counts only).
function nearestBucket(start,matches){const d=Math.min(...matches.map(m=>Math.abs(dt(m.datetime)-start)/60000));
 return !Number.isFinite(d)?"none":d<=90?"<=90m":d<=180?"<=3h":d<=720?"<=12h":">12h";}
// Normalized match list for the kill model from (a) archived full match documents and (b) the recent per-map rows embedded in
// upcoming match pages (used only for matches with no full document). Every match must start before the clock.
function historyMatches(docs,pageRows,beforeMs,sport="COD"){
 const full=KM.normalize(docs.filter(d=>dt(d?.match?.datetime??d?.match?.completedAt??"")<beforeMs),sport);
 const have=new Set(full.map(m=>m.matchId)),by=new Map();
 for(const r of pageRows){if(have.has(r.matchId)||!(dt(r.matchDatetime)<beforeMs)||!Number.isSafeInteger(r.matchTeam1Id)||!Number.isSafeInteger(r.matchTeam2Id))continue;
  const opp=r.teamId===r.matchTeam1Id?r.matchTeam2Id:r.teamId===r.matchTeam2Id?r.matchTeam1Id:null;if(opp===null)continue;
  const m=by.get(r.matchId)??by.set(r.matchId,{matchId:r.matchId,t:dt(r.matchDatetime),games:new Map(),rows:new Map()}).get(r.matchId);
  m.games.set(r.gameNum,{gameNum:r.gameNum,mode:String(r.modeId),team1Id:r.matchTeam1Id,team2Id:r.matchTeam2Id,units:1});
  m.rows.set(r.playerId+"|"+r.gameNum,{player:"id:"+r.playerId,teamId:r.teamId,oppId:opp,gameNum:r.gameNum,mode:String(r.modeId),units:1,kills:r.kills});}
 const partial=[...by.values()].map(m=>({matchId:m.matchId,t:m.t,games:[...m.games.values()].sort((a,b)=>a.gameNum-b.gameNum),rows:[...m.rows.values()],partial:true}));
 return [...full,...partial].sort((a,b)=>a.t-b.t||a.matchId-b.matchId);
}
// Modes of the listed maps: the match's own picks when they cover every listed map; otherwise the opening modes shared by
// every one of the (at least five) most recent completed matches within 60 days before the clock; see below for the stale fallback.
function modesFor(maps,picks,matches,beforeMs,{allowStale=true}={}){
 const byNum=new Map((picks??[]).map(p=>[p.mapNumber,String(p.modeId)]));
 if(maps.every(n=>byNum.has(n)))return {status:"ok",source:"match_picks",modes:maps.map(n=>byNum.get(n))};
 const eligible=matches.filter(m=>!m.partial&&m.t<beforeMs&&maps.every(n=>m.games.some(g=>g.gameNum===n)));
 const unanimous=list=>{const seq=list.map(m=>maps.map(n=>m.games.find(g=>g.gameNum===n).mode).join(","));return new Set(seq).size===1?seq[0].split(","):null;};
 const recent=eligible.filter(m=>m.t>=beforeMs-60*DAY).slice(-10);
 if(recent.length>=5){const s=unanimous(recent);return s?{status:"ok",source:"recent_matches",modes:s,recentMatches:recent.length}:{status:"mode_sequence_varies",recentMatches:recent.length};}
 // No recent competition (for example a season opener): the opening modes of the latest ten completed matches, if unanimous,
 // labelled stale. Grading checks the modes actually played and scores mismatches separately.
 const last=eligible.slice(-10);
 if(!allowStale||last.length<5)return {status:"mode_sequence_unverified",recentMatches:recent.length};
 const s=unanimous(last);if(!s)return {status:"mode_sequence_varies",recentMatches:recent.length};
 return {status:"ok",source:"latest_completed_sequence_stale",modes:s,recentMatches:recent.length,lastMatchAt:new Date(last[last.length-1].t).toISOString()};
}
// Probabilities for a negative-binomial total against a line (a push only on an integer line).
function sides(mu,alpha,line){
 const m=Math.max(0.05,mu);
 if(Number.isInteger(line)){const under=line>0?KM.cdf(line-1,m,alpha):0,push=Math.exp(KM.logPmf(line,m,alpha));return {pHigher:Math.max(0,1-under-push),pLower:under,pPush:push};}
 const under=KM.cdf(Math.floor(line),m,alpha);return {pHigher:Math.max(0,1-under),pLower:under,pPush:0};
}
// Model fit from history before the clock: final online dispersion per predictor from the rolling backtest (no outcome fitting).
function fitState(matches,sport="COD"){
 const state=KM.emptyState();for(const m of matches)KM.fold(state,m,sport);
 const bt=matches.filter(m=>!m.partial).length>=50?KM.backtest(matches.filter(m=>!m.partial),sport):null;
 const a=k=>bt?.models?.[k]?.finalAlpha;const alpha={model:Number.isFinite(a("model"))?a("model"):0.1,recentAverage:Number.isFinite(a("recentAverage"))?a("recentAverage"):0.1,leagueAverage:Number.isFinite(a("leagueAverage"))?a("leagueAverage"):0.1};
 return {sport,state,alpha,historyMatches:matches.length,fullMatches:matches.filter(m=>!m.partial).length};
}
// Smoothed share of the player's earlier matches whose listed-map total beat the line (same map numbers).
function historicalFrequency(matches,player,maps,line){
 let n=0,over=0,push=0;
 for(const m of matches){const rows=m.rows.filter(r=>r.player===player&&maps.includes(r.gameNum));if(new Set(rows.map(r=>r.gameNum)).size!==maps.length)continue;
  const y=rows.reduce((s,r)=>s+r.kills,0);n++;if(y>line)over++;else if(y===line)push++;}
 if(n<5)return null;const p=(over+1)/(n-push+2);return {pHigher:p,pLower:1-p,n};
}
function forecastOffer(fit,matches,{playerId,opponentId,maps,modes,line}){
 const key="id:"+playerId,x=KM.predictPlayer(fit.state,fit.sport??"COD",key,opponentId,modes);
 if(x.status!=="predicted")return {status:x.status,priorMaps:x.priorMaps??null};
 const r=v=>Math.round(v*1e4)/1e4,pack=(mu,alpha)=>{const s=sides(mu,alpha,line);return {mean:r(mu),alpha:r(alpha),pHigher:r(s.pHigher),pLower:r(s.pLower),pPush:r(s.pPush)};};
 return {status:"forecast",priorMaps:x.priorMaps,model:pack(x.mu,fit.alpha.model),recentAverage:pack(x.recent,fit.alpha.recentAverage),leagueAverage:pack(x.league,fit.alpha.leagueAverage),
  historicalFrequency:historicalFrequency(matches,key,maps,line)};
}
// Independent settlement from the BreakingPoint match's own games (collect-breakingpoint-cod.cjs matchGames output).
function settle(row,g,{now}){
 if(!g)return {status:"pending",reason:now>dt(row.startAt)+2*DAY?"match_unavailable_after_48h":"match_unavailable"};
 if(g.match.matchId!==row.bp.matchId)return {status:"pending",reason:"match_id_mismatch"};
 const done=Boolean(g.match.completedAt)||Number.isSafeInteger(g.match.winnerId)||g.match.completed===true;
 if(!done)return {status:"pending",reason:now>dt(row.startAt)+2*DAY?"not_completed_after_48h":"not_completed"};
 let total=0;
 for(const n of row.maps){const game=g.games.find(x=>x.gameNum===n);
  if(!game)return {status:"void",reason:"listed_map_not_played"};
  if(game.playerStatsStatus!=="populated")return {status:"pending",reason:"map_statistics_not_populated"};
  const p=g.players.find(x=>x.gameNum===n&&x.playerId===row.bp.playerId);
  if(!p)return {status:"void",reason:"player_not_on_every_listed_map"};
  if(p.teamId!==row.bp.teamId)return {status:"pending",reason:"player_team_changed"};
  total+=p.kills;}
 const played=row.maps.map(n=>String(g.games.find(x=>x.gameNum===n).modeId));
 const modeMatch=Array.isArray(row.modes)?row.modes.every((m,i)=>m===played[i]):null;
 return {status:"graded",actual:total,outcome:total>row.line?"higher":total<row.line?"lower":"push",modesPlayed:played,modeMatch};
}
// Aggregate scores on graded non-push rows, by group (for example tier), for every predictor that produced a probability.
const PREDICTORS=["model","recentAverage","leagueAverage","historicalFrequency"];
function score(rows){
 const groups={};
 for(const x of rows){if(x.result?.status!=="graded"||x.result.outcome==="push")continue;const y=x.result.outcome==="higher"?1:0;
  const g=groups[x.group]??={n:0,higherRate:0};g.n++;g.higherRate+=y;
  for(const k of PREDICTORS){const f=x.forecast?.[k];if(!f)continue;const p=Math.min(0.999,Math.max(0.001,f.pHigher/(f.pHigher+f.pLower)));
   const s=g[k]??={n:0,brier:0,logLoss:0,correct:0};s.n++;s.brier+=(p-y)**2;s.logLoss-=y?Math.log(p):Math.log(1-p);if((p>=0.5)===(y===1))s.correct++;}}
 const r=v=>Math.round(v*1e4)/1e4;
 for(const g of Object.values(groups)){g.higherRate=r(g.higherRate/g.n);for(const k of PREDICTORS)if(g[k]){const s=g[k];s.brier=r(s.brier/s.n);s.logLoss=r(s.logLoss/s.n);s.hitRate=r(s.correct/s.n);delete s.correct;}}
 return groups;
}
module.exports={nearestBucket,norm,sameMaps,supportedOffers,rosterOf,rosterChanges,bindGame,historyMatches,modesFor,sides,fitState,historicalFrequency,forecastOffer,settle,score,PREDICTORS};
