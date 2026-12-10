"use strict";
// Player kill models for Call of Duty (maps 1-3) and Counter-Strike 2 (maps 1-2) from BreakingPoint per-map rows.
// Rolling-origin backtest: every prediction uses only matches that started before the predicted match. Hyperparameters
// are fixed in advance (below) and never fitted to evaluation outcomes; dispersion is estimated online from earlier residuals.
// Research only. Output is aggregate metrics; no player, team or match identifiers are published.
const KIND="esports_kill_model_evaluation_v1";
const SPORTS={
 COD:{mapsCounted:3,unit:"map",playerPrior:4,opponentPrior:40,halfLife:15},
 CS2:{mapsCounted:2,unit:"round",playerPrior:60,opponentPrior:600,halfLife:15},
 // Valorant (VLR.gg per-map rows): same round-rate structure and fixed priors as CS2, chosen before any evaluation.
 VALORANT:{mapsCounted:2,unit:"round",playerPrior:60,opponentPrior:600,halfLife:15},
};
const perRound=sport=>SPORTS[sport]?.unit==="round";
const MIN_PRIOR_MAPS=5,ALPHA_START=0.1,ALPHA_MIN_RESIDUALS=50;
const finite=x=>typeof x==="number"&&Number.isFinite(x);

// Normalize archived match documents into chronological matches with per-map player rows and team pairing.
const quarantined={placeholderMaps:0};
function normalize(docs,sport){
 const out=new Map();
 for(const d of docs){
  const m=d?.match,t=Date.parse(m?.datetime??m?.completedAt??"");
  if(!m||!Number.isSafeInteger(m.matchId)||!Number.isFinite(t)||!Array.isArray(d.games)||!Array.isArray(d.players))continue;
  if(out.has(m.matchId))continue;// embedded copies of the same match count once
  const games=new Map();
  for(const g of d.games){
   if(!Number.isSafeInteger(g?.gameNum)||!Number.isSafeInteger(g.team1Id)||!Number.isSafeInteger(g.team2Id))continue;
   const rounds=finite(g.team1Score)&&finite(g.team2Score)&&g.team1Score+g.team2Score>0?g.team1Score+g.team2Score:null;
   games.set(g.gameNum,{gameNum:g.gameNum,mode:perRound(sport)?sport.toLowerCase():String(g.modeId),team1Id:g.team1Id,team2Id:g.team2Id,units:perRound(sport)?rounds:1});
  }
  // Quarantine placeholder maps (every player 0 kills and 0 deaths on a scored map): missing, never zero.
  const placeholder=new Set([...games.values()].filter(g=>{const ps=d.players.filter(p=>p?.gameNum===g.gameNum);
   const score=d.games.find(x=>x.gameNum===g.gameNum);return ps.length&&((score?.team1Score??0)+(score?.team2Score??0))>0&&ps.every(p=>p.kills===0&&p.deaths===0);}).map(g=>g.gameNum));
  if(placeholder.size)quarantined.placeholderMaps+=placeholder.size;
  for(const n of placeholder)games.delete(n);
  const rows=[];
  for(const p of d.players){
   const g=games.get(p?.gameNum);if(!g||!Number.isSafeInteger(p.teamId)||!Number.isSafeInteger(p.kills)||p.kills<0)continue;
   const opp=p.teamId===g.team1Id?g.team2Id:p.teamId===g.team2Id?g.team1Id:null;if(opp===null||!finite(g.units))continue;
   const who=Number.isSafeInteger(p.playerId)?"id:"+p.playerId:p.teamId+":"+String(p.playerTag??"").trim().toLowerCase();
   if(who.endsWith(":"))continue;
   rows.push({player:who,teamId:p.teamId,oppId:opp,gameNum:g.gameNum,mode:g.mode,units:g.units,kills:p.kills});
  }
  if(!games.size)continue;
  out.set(m.matchId,{matchId:m.matchId,t,games:[...games.values()].sort((a,b)=>a.gameNum-b.gameNum),rows});
 }
 return [...out.values()].sort((a,b)=>a.t-b.t||a.matchId-b.matchId);
}

// Negative binomial (Poisson when alpha is ~0) pmf and cdf for a mean mu and dispersion alpha (var = mu + alpha mu^2).
function logPmf(y,mu,alpha){
 if(!(mu>0))return y===0?0:-Infinity;
 if(!(alpha>1e-6)){let s=y*Math.log(mu)-mu;for(let k=2;k<=y;k++)s-=Math.log(k);return s;}
 const r=1/alpha,p=r/(r+mu);let s=r*Math.log(p)+y*Math.log1p(-p);for(let k=0;k<y;k++)s+=Math.log(k+r)-Math.log(k+1);return s;
}
function cdf(y,mu,alpha){let c=0;for(let k=0;k<=y;k++)c+=Math.exp(logPmf(k,mu,alpha));return Math.min(1,c);}
function quantile(q,mu,alpha){let c=0;for(let k=0;k<5000;k++){c+=Math.exp(logPmf(k,mu,alpha));if(c>=q)return k;}return 5000;}

function ewRate(list,hl){// list: oldest -> newest {kills,units}
 let num=0,den=0;const n=list.length;
 for(let i=0;i<n;i++){const w=Math.pow(0.5,(n-1-i)/hl);num+=w*list[i].kills;den+=w*list[i].units;}
 return {num,den};
}
// Online dispersion from earlier residuals only (method of moments), separately per predictor.
function makeAlpha(){
 const s={n:0,sq:0,mu:0,mu2:0};
 return {get:()=>s.n<ALPHA_MIN_RESIDUALS?ALPHA_START:Math.max(0,Math.min(2,(s.sq-s.mu)/s.mu2)),
  add:(y,mu)=>{s.n++;s.sq+=(y-mu)**2;s.mu+=mu;s.mu2+=mu*mu;}};
}

// Model state built only from matches folded in so far (strictly earlier than any prediction made from it).
function emptyState(){return {player:new Map(),opp:new Map(),league:new Map(),unitsHist:[]};}
function fold(state,mt,sport){
 for(const r of mt.rows){
  const h=state.player.get(r.player)??state.player.set(r.player,[]).get(r.player);h.push({mode:r.mode,kills:r.kills,units:r.units,teamId:r.teamId,t:mt.t});
  const ok=r.oppId+"|"+r.mode,o=state.opp.get(ok)??state.opp.set(ok,{k:0,u:0}).get(ok);o.k+=r.kills;o.u+=r.units;
  const l=state.league.get(r.mode)??state.league.set(r.mode,{k:0,u:0}).get(r.mode);l.k+=r.kills;l.u+=r.units;
 }
 if(perRound(sport))for(const g of mt.games)if(finite(g.units))state.unitsHist.push(g.units);
}
// Expected kills over the given map modes for one player against one opponent, from the state alone.
function predictPlayer(state,sport,key,oppId,modes){
 const cfg=SPORTS[sport],hist=state.player.get(key)??[];
 if(hist.length<MIN_PRIOR_MAPS)return {status:"insufficient_history",priorMaps:hist.length};
 const avgUnits=perRound(sport)?(state.unitsHist.length?state.unitsHist.reduce((s,x)=>s+x,0)/state.unitsHist.length:null):1;
 if(!finite(avgUnits))return {status:"no_round_history"};
 let mu=0,base=0;
 for(const mode of modes){
  const lg=state.league.get(mode),L=lg&&lg.u>0&&lg.k>0?lg.k/lg.u:null;if(L===null)return {status:"no_league_rate"};
  const own=ewRate(hist.filter(h=>h.mode===mode),cfg.halfLife);
  const rate=(own.num+cfg.playerPrior*L)/(own.den+cfg.playerPrior);
  const o=state.opp.get(oppId+"|"+mode)??{k:0,u:0};
  const factor=Math.min(1.25,Math.max(0.8,((o.k+cfg.opponentPrior*L)/(o.u+cfg.opponentPrior))/L));
  mu+=rate*factor*avgUnits;base+=L*avgUnits;
 }
 const last=hist.slice(-10),K=modes.length;
 const recent=last.reduce((s,h)=>s+h.kills,0)/last.length*K*(perRound(sport)?avgUnits/(last.reduce((s,h)=>s+h.units,0)/last.length):1);
 return {status:"predicted",mu,recent,league:base,priorMaps:hist.length};
}
// Match-clustered paired bootstrap of the log-score difference (model minus recent average; positive favours the model).
function bootstrapGain(preds,seed){
  const by=new Map();preds.model.forEach((x,j)=>{const b=preds.recentAverage[j];const d=logPmf(x.y,x.mu,x.alpha)-logPmf(b.y,b.mu,b.alpha);(by.get(x.matchId)??by.set(x.matchId,[]).get(x.matchId)).push(d);});
  const cl=[...by.values()];if(cl.length<10)return null;
  let st=seed>>>0;const rnd=()=>{st=(st*1664525+1013904223)>>>0;return st/4294967296;};
  const draws=[];for(let i=0;i<1000;i++){let s=0,n=0;for(let j=0;j<cl.length;j++){const a=cl[Math.floor(rnd()*cl.length)];for(const v of a){s+=v;n++;}}draws.push(s/n);}
  draws.sort((a,b)=>a-b);const all=cl.flat();
  return {matches:cl.length,rows:all.length,logScoreGain:Math.round(all.reduce((s,v)=>s+v,0)/all.length*1e4)/1e4,ci95:[Math.round(draws[25]*1e4)/1e4,Math.round(draws[974]*1e4)/1e4]};
}
function metrics(list){
  if(!list.length)return {n:0};
  let ae=0,se=0,ls=0,in50=0,in80=0,brier=0,over=0;
  for(const x of list){
   ae+=Math.abs(x.y-x.mu);se+=(x.y-x.mu)**2;ls+=logPmf(x.y,x.mu,x.alpha);
   const lo50=quantile(0.25,x.mu,x.alpha),hi50=quantile(0.75,x.mu,x.alpha),lo80=quantile(0.1,x.mu,x.alpha),hi80=quantile(0.9,x.mu,x.alpha);
   if(x.y>=lo50&&x.y<=hi50)in50++;if(x.y>=lo80&&x.y<=hi80)in80++;
   const pOver=1-cdf(Math.floor(x.line),x.mu,x.alpha),yo=x.y>x.line?1:0;brier+=(pOver-yo)**2;over+=yo;
  }
  const n=list.length,r=v=>Math.round(v*1e4)/1e4;
  return {n,matches:new Set(list.map(x=>x.matchId)).size,mae:r(ae/n),rmse:r(Math.sqrt(se/n)),meanLogScore:r(ls/n),
   coverage50:r(in50/n),coverage80:r(in80/n),proxyLineBrier:r(brier/n),proxyLineOverRate:r(over/n),finalAlpha:r(list[list.length-1].alpha)};
 }
function backtest(matches,sport,{warmupShare=0.3,seed=7,keepPredictions=false}={}){
 const cfg=SPORTS[sport];if(!cfg)throw Error("unknown_sport");
 const K=cfg.mapsCounted,state=emptyState();
 const preds={model:[],recentAverage:[],leagueAverage:[]},alphas={model:makeAlpha(),recentAverage:makeAlpha(),leagueAverage:makeAlpha()};
 const warm=Math.floor(matches.length*warmupShare);
 let skipped={insufficientHistory:0,fewerMaps:0,missedMap:0,noLeagueRate:0};
 matches.forEach((mt,i)=>{
  // 1) predict (strictly prior state), 2) then fold this match into the state.
  if(i>=warm){
   const first=mt.games.slice(0,K);
   if(first.length<K||first.some((g,j)=>g.gameNum!==j+1))skipped.fewerMaps++;
   else{
    const players=new Map();
    for(const r of mt.rows)if(r.gameNum<=K){const p=players.get(r.player)??players.set(r.player,{teamId:r.teamId,oppId:r.oppId,maps:new Set(),y:0}).get(r.player);p.maps.add(r.gameNum);p.y+=r.kills;}
    for(const [key,p] of players){
     if(p.maps.size<K){skipped.missedMap++;continue;}
     const x=predictPlayer(state,sport,key,p.oppId,first.map(g=>g.mode));
     if(x.status==="insufficient_history"){skipped.insufficientHistory++;continue;}
     if(x.status!=="predicted"){skipped.noLeagueRate++;continue;}
     const row={matchId:mt.matchId,y:p.y,line:Math.floor(x.recent)+0.5};
     for(const [name,m] of [["model",x.mu],["recentAverage",x.recent],["leagueAverage",x.league]]){
      const mm=Math.max(0.05,m);const a=alphas[name].get();preds[name].push({...row,mu:mm,alpha:a});alphas[name].add(p.y,mm);
     }
    }
   }
  }
  fold(state,mt,sport);
 });
 const boot=bootstrapGain(preds,seed);
 return {sport,mapsCounted:K,matches:matches.length,warmupMatches:warm,evaluatedMatches:new Set(preds.model.map(x=>x.matchId)).size,skipped,
  models:{model:metrics(preds.model),recentAverage:metrics(preds.recentAverage),leagueAverage:metrics(preds.leagueAverage)},modelVsRecentAverage:boot,
  ...(keepPredictions?{predictions:preds}:{})};
}

// League of Legends from gol.gg player matchlists: per player-game kills. Dates are days, so every game on a date is
// predicted from games on earlier dates only (no same-series leakage). Same fixed priors and online dispersion.
const LOL={playerPrior:5,halfLife:15};
function lolRows(docs){
 const seen=new Map();
 for(const d of docs){if(d?.kind!=="golgg_lol_player_matchlist_v1"||!Number.isSafeInteger(d.playerId)||!Array.isArray(d.rows))continue;
  for(const r of d.rows){if(!Number.isSafeInteger(r?.gameId)||!/^\d{4}-\d{2}-\d{2}$/.test(r.date??"")||!Number.isSafeInteger(r.kills)||r.kills<0)continue;
   const k=d.playerId+"|"+r.gameId;if(!seen.has(k))seen.set(k,{player:d.playerId,gameId:r.gameId,date:r.date,kills:r.kills});}}
 return [...seen.values()].sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:a.gameId-b.gameId);
}
function lolBacktest(rows,{warmupShare=0.3,seed=7,keepPredictions=false,sport="LOL"}={}){
 const dates=[...new Set(rows.map(r=>r.date))];const warm=Math.floor(dates.length*warmupShare),warmDate=dates[warm];
 const hist=new Map();let lk=0,ln=0;const preds={model:[],recentAverage:[],leagueAverage:[]},alphas={model:makeAlpha(),recentAverage:makeAlpha(),leagueAverage:makeAlpha()};
 let skipped={insufficientHistory:0};
 for(let i=0;i<rows.length;){
  const d=rows[i].date;let j=i;while(j<rows.length&&rows[j].date===d)j++;const day=rows.slice(i,j);
  if(warmDate&&d>=warmDate&&ln>0){const L=lk/ln;
   for(const r of day){const h=hist.get(r.player)??[];if(h.length<MIN_PRIOR_MAPS){skipped.insufficientHistory++;continue;}
    const own=ewRate(h.map(k=>({kills:k,units:1})),LOL.halfLife),mu=(own.num+LOL.playerPrior*L)/(own.den+LOL.playerPrior);
    const last=h.slice(-10),recent=last.reduce((s,x)=>s+x,0)/last.length;const row={matchId:d,y:r.kills,line:Math.floor(recent)+0.5};
    for(const [name,m] of [["model",mu],["recentAverage",recent],["leagueAverage",L]]){const mm=Math.max(0.05,m);const a=alphas[name].get();preds[name].push({...row,mu:mm,alpha:a});alphas[name].add(r.kills,mm);}}}
  for(const r of day){(hist.get(r.player)??hist.set(r.player,[]).get(r.player)).push(r.kills);lk+=r.kills;ln++;}
  i=j;
 }
 return {sport,scope:"per game",games:new Set(rows.map(r=>r.gameId)).size,playerGames:rows.length,players:hist.size,dates:dates.length,warmupDates:warm,evaluatedDates:new Set(preds.model.map(x=>x.matchId)).size,skipped,
  models:{model:metrics(preds.model),recentAverage:metrics(preds.recentAverage),leagueAverage:metrics(preds.leagueAverage)},modelVsRecentAverage:bootstrapGain(preds,seed),...(keepPredictions?{predictions:preds}:{})};
}
// Dota 2 from OpenDota professional matches: each match is one map; per-player map kills, by date.
function dotaRows(docs){
 const seen=new Map();
 for(const d of docs){if(d?.kind!=="opendota_pro_match_v1"||!Array.isArray(d.players))continue;const date=String(d.startTime).slice(0,10);
  for(const p of d.players){if(!Number.isSafeInteger(p?.accountId)||!Number.isSafeInteger(p.kills))continue;const k=p.accountId+"|"+d.matchId;
   if(!seen.has(k))seen.set(k,{player:p.accountId,gameId:d.matchId,date,kills:p.kills});}}
 return [...seen.values()].sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:a.gameId-b.gameId);
}
function evaluate(docsBySport,{generatedAt}){
 const results={};
 for(const [sport,docs] of Object.entries(docsBySport)){quarantined.placeholderMaps=0;
  results[sport]=sport==="LOL"?lolBacktest(lolRows(docs)):sport==="DOTA2"?lolBacktest(dotaRows(docs),{sport:"DOTA2"}):backtest(normalize(docs,sport),sport);
  if(!["LOL","DOTA2"].includes(sport))results[sport].quarantinedPlaceholderMaps=quarantined.placeholderMaps;}
 return {kind:KIND,generatedAt,researchOnly:true,modelApproved:false,promotionEligible:false,paidRequests:0,
  method:{split:"rolling origin: each prediction uses only matches that started earlier; the first 30% of matches only build history",
   model:"LoL: per-game exponentially weighted kills (half-life 15 games) shrunk to the league mean with 5 pseudo-games, scored by date. COD/CS2: per-mode exponentially weighted kill rate (half-life 15 maps) shrunk to the league mode rate, times an opponent allowance factor shrunk and bounded 0.8-1.25; CS2 rates are per round times the average rounds per map so far",
   dispersion:"negative binomial, dispersion estimated online from earlier residuals only",
   baselines:"recentAverage: the player's last 10 maps; leagueAverage: league mode rate with no player information",
   proxyLine:"floor of the recent average plus 0.5; a stand-in for a line built only from the player's own history, not a market line",
   fixedHyperparameters:SPORTS,minimumPriorMaps:MIN_PRIOR_MAPS,
   note:"no hyperparameter was fitted to these outcomes; board-line evaluation happens when archived esports props are graded"},
  results};
}
function validatePublic(x){
 if(x?.kind!==KIND||x.modelApproved!==false||x.promotionEligible!==false||x.paidRequests!==0||/"(matchId|playerId|player|teamId|playerTag)"/.test(JSON.stringify(x)))throw Error("esports_kill_model_contract");
 return true;
}
module.exports={KIND,SPORTS,LOL,lolRows,dotaRows,lolBacktest,metrics,bootstrapGain,makeAlpha,normalize,backtest,evaluate,validatePublic,logPmf,cdf,quantile,emptyState,fold,predictPlayer};
