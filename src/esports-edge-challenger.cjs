"use strict";
// Esports edge challenger (research only; never alters frozen forecasts or frozen model versions).
// One rolling-origin engine for COD, CS2, Valorant, Dota 2 and LoL that starts from the CURRENT published model of each
// title and multiplies in pregame "edge" features, each switchable for an ablation:
//   winProb : team map-level Elo win probability (series length / blowout risk), residual-calibrated by bucket
//   mapPool : expected maps from both teams' recent map play (COD: map within the fixed mode), player's map-specific rate
//             and the map's typical length (round titles), bucketed and residual-calibrated; not applicable to Dota 2 / LoL
//   role    : role group (Valorant agent class, Dota lane role, else team kill-share tercile), residual-calibrated
//   pace    : both teams' recent map length (rounds, minutes) or COD total kills per map vs league, residual-calibrated
//   roster  : new team, stand-in on the player's team, long break (>21 days) or Dota patch change, residual-calibrated
//   tier    : event strength (mean Elo of the two teams; LoL tournament keywords), residual-calibrated
// Every feature uses only matches folded in before the predicted match (whole batches for date-only sources).
// Residual calibration: factor = (sum of outcomes + C) / (sum of predictions + C) over earlier rows in the same bucket,
// bounded 0.85-1.15. Hyperparameters are fixed below before any evaluation; nothing is fitted to evaluation outcomes.
// Output is aggregate only: no player, team or match identifiers.
const KM=require("./esports-kill-model.cjs");
const KIND="esports_edge_challenger_evaluation_v1";
const FEATURES=["winProb","mapPool","role","pace","roster","tier"];
const FIXED={eloStart:1500,eloK:24,residualPseudo:300,factorBounds:[0.85,1.15],mapPseudoRounds:100,mapPseudoMaps:5,
 mapLengthPseudo:20,teamRecentMaps:20,leagueRecentMaps:200,paceRecentMaps:10,longBreakDays:21,standInRecentMatches:5,
 ewHalfLife:15,ewPrior:5,minPriorMaps:5,listedMaps:{COD:3,CS2:2,VALORANT:2,DOTA2:1,LOL:1}};
const DAY=86400000,finite=x=>typeof x==="number"&&Number.isFinite(x);
const clamp=(x,[lo,hi]=FIXED.factorBounds)=>Math.min(hi,Math.max(lo,x));
const VAL_ROLE={jett:"duelist",raze:"duelist",reyna:"duelist",phoenix:"duelist",yoru:"duelist",neon:"duelist",iso:"duelist",waylay:"duelist",
 sova:"initiator",breach:"initiator",skye:"initiator",kayo:"initiator","kay/o":"initiator",fade:"initiator",gekko:"initiator",tejo:"initiator",
 brimstone:"controller",viper:"controller",omen:"controller",astra:"controller",harbor:"controller",clove:"controller",
 sage:"sentinel",cypher:"sentinel",killjoy:"sentinel",chamber:"sentinel",deadlock:"sentinel",vyse:"sentinel",veto:"sentinel"};
const LOL_TIER1=/\b(lck|lpl|lec|lcs|lta|worlds?|msi|first stand|world championship|mid-season)\b/i;
const roundTitle=t=>t==="CS2"||t==="VALORANT";

// ---------- normalization into one match shape ----------
// match: {matchId,t,title,event,patch,games:[{gameNum,map,mode,units,team1Id,team2Id,winner,minutes}],rows:[{player,teamId,oppId,gameNum,kills,units,mode,map,role}]}
function fromKillModelDocs(docs,title){
 const km=KM.normalize(docs,title),extra=new Map();
 for(const d of docs){const id=d?.match?.matchId;if(!Number.isSafeInteger(id)||extra.has(id))continue;
  const g=new Map();for(const x of d.games??[]){const s1=x.team1Score,s2=x.team2Score;
   const winner=Number.isSafeInteger(x.winnerId)?x.winnerId:finite(s1)&&finite(s2)&&s1!==s2?(s1>s2?x.team1Id:x.team2Id):null;
   g.set(x.gameNum,{map:x.map??x.mapName??(x.mapId!=null?String(x.mapId):null),winner});}
  const agent=new Map();for(const p of d.players??[])if(p?.agent)agent.set((Number.isSafeInteger(p.playerId)?"id:"+p.playerId:p.teamId+":"+String(p.playerTag??"").trim().toLowerCase())+"|"+p.gameNum,String(p.agent).toLowerCase());
  extra.set(id,{g,agent,event:d.match.eventId??d.match.tournament??null});}
 return km.map(m=>{const e=extra.get(m.matchId);
  const games=m.games.map(g=>{const x=e?.g.get(g.gameNum)??{};const map=x.map?String(x.map).toLowerCase():null;
   return {...g,map:title==="COD"?(map?g.mode+"|"+map:null):map,winner:x.winner??null};});
  const gm=new Map(games.map(g=>[g.gameNum,g]));
  return {matchId:m.matchId,t:m.t,title,event:e?.event??null,patch:null,games,
   rows:m.rows.map(r=>({...r,map:gm.get(r.gameNum)?.map??null,role:title==="VALORANT"?VAL_ROLE[e?.agent.get(r.player+"|"+r.gameNum)]??null:null}))};});
}
// Kaggle CS2 per-map records (collect-kaggle-cs2.cjs mapRecords) -> match documents that keep map names.
function cs2DocsFromRecords(records){
 const by=new Map();for(const r of records??[])(by.get(r.matchId)??by.set(r.matchId,[]).get(r.matchId)).push(r);
 const docs=[];const int=s=>{const n=Number(s);return Number.isSafeInteger(n)?n:null;};
 for(const [mid,maps] of by){maps.sort((x,y)=>Number(x.gameId)-Number(y.gameId));
  const total=maps[0].score1Match!=null&&maps[0].score2Match!=null?maps[0].score1Match+maps[0].score2Match:null;if(total!==null&&total!==maps.length)continue;
  const matchId=int(mid);if(matchId===null)continue;const games=[],players=[];let ok=true;
  maps.forEach((m,i)=>{const t1=int(m.team1Id),t2=int(m.team2Id);if(t1===null||t2===null){ok=false;return;}
   games.push({gameNum:i+1,team1Id:t1,team2Id:t2,team1Score:m.score1,team2Score:m.score2,mapName:m.mapName});
   for(const p of m.players??[]){const pid=int(p.playerId),tid=int(p.teamId);if(pid===null||tid===null||!Number.isSafeInteger(p.kills)){ok=false;return;}players.push({gameNum:i+1,playerId:pid,teamId:tid,kills:p.kills,deaths:p.deaths??null});}});
  if(ok)docs.push({match:{matchId,datetime:maps[0].startAt,team1Id:int(maps[0].team1Id),team2Id:int(maps[0].team2Id),tournament:maps[0].tournament??null},games,players});}
 return docs;
}
// OpenDota pro maps grouped into series (seriesId, else the single map). Each map is predicted from pre-series state.
function fromOpenDota(docs){
 const series=new Map(),seen=new Set();
 for(const d of docs){if(d?.kind!=="opendota_pro_match_v1"||!Array.isArray(d.players)||seen.has(d.matchId)||!Number.isSafeInteger(d.durationSeconds))continue;seen.add(d.matchId);
  const k=Number.isSafeInteger(d.seriesId)&&d.seriesId>0?"s"+d.seriesId:"m"+d.matchId;(series.get(k)??series.set(k,[]).get(k)).push(d);}
 const out=[];let seq=0;
 for(const maps of series.values()){maps.sort((a,b)=>Date.parse(a.startTime)-Date.parse(b.startTime));const t=Date.parse(maps[0].startTime);if(!finite(t))continue;
  const games=[],rows=[];
  maps.forEach((d,i)=>{const n=i+1;games.push({gameNum:n,map:null,mode:"dota2",units:1,team1Id:d.radiantTeamId,team2Id:d.direTeamId,winner:d.radiantWin?d.radiantTeamId:d.direTeamId,minutes:d.durationSeconds/60});
   for(const p of d.players){if(!Number.isSafeInteger(p?.accountId)||!Number.isSafeInteger(p.kills)||p.teamId==null||p.opponentTeamId==null)continue;
    rows.push({player:"id:"+p.accountId,teamId:p.teamId,oppId:p.opponentTeamId,gameNum:n,kills:p.kills,units:1,mode:"dota2",map:null,role:p.laneRole??null});}});
  out.push({matchId:++seq,t,title:"DOTA2",event:maps[0].leagueId??null,patch:maps[0].patch??null,games,rows});}
 return out.sort((a,b)=>a.t-b.t||a.matchId-b.matchId);
}
// gol.gg player matchlists: no team ids, so each date is one batch; each game is its own "map".
function fromGolgg(docs){
 const seen=new Map();
 for(const d of docs){if(d?.kind!=="golgg_lol_player_matchlist_v1"||!Number.isSafeInteger(d.playerId)||!Array.isArray(d.rows))continue;
  for(const r of d.rows){if(!Number.isSafeInteger(r?.gameId)||!/^\d{4}-\d{2}-\d{2}$/.test(r.date??"")||!Number.isSafeInteger(r.kills)||r.kills<0)continue;
   const k=d.playerId+"|"+r.gameId;if(seen.has(k))continue;const mm=/^(\d+):(\d{2})$/.exec(String(r.duration??""));
   seen.set(k,{player:"id:"+d.playerId,gameId:r.gameId,date:r.date,kills:r.kills,minutes:mm?Number(mm[1])+Number(mm[2])/60:null,tournament:r.tournament??null});}}
 const by=new Map();for(const r of seen.values())(by.get(r.date)??by.set(r.date,[]).get(r.date)).push(r);
 let seq=0;return [...by.entries()].sort((a,b)=>a[0]<b[0]?-1:1).map(([date,rs])=>{const t=Date.parse(date+"T00:00:00Z");
  const games=new Map();for(const r of rs)if(!games.has(r.gameId))games.set(r.gameId,{gameNum:1,gameId:r.gameId,map:null,mode:"lol",units:1,team1Id:null,team2Id:null,winner:null,minutes:r.minutes});
  return {matchId:++seq,t,title:"LOL",batchByDate:true,event:null,patch:null,games:[...games.values()],
   rows:rs.map(r=>({player:r.player,teamId:null,oppId:null,gameNum:1,gameId:r.gameId,kills:r.kills,units:1,mode:"lol",map:null,role:null,tournament:r.tournament,minutes:r.minutes}))};});
}

// ---------- engine state ----------
function newState(title){
 return {title,km:KM.emptyState(),ew:new Map(),lk:0,ln:0,elo:new Map(),teamMaps:new Map(),leagueMaps:[],playerMap:new Map(),playerAll:new Map(),
  mapLen:new Map(),teamPace:new Map(),leaguePace:{s:0,n:0},playerLast:new Map(),teamLineups:new Map(),playerMeta:new Map(),
  resid:{single:{},joint:{}}};
}
const elo=(S,id)=>S.elo.get(id)??FIXED.eloStart;
const winP=(S,team,opp)=>1/(1+10**((elo(S,opp)-elo(S,team))/400));
function bucketWin(p){return p<0.3?"<.30":p<0.45?".30-.45":p<=0.55?".45-.55":p<=0.7?".55-.70":">.70";}
function bucketPace(r){return r<0.94?"<.94":r<0.98?".94-.98":r<=1.02?".98-1.02":r<=1.06?"1.02-1.06":">1.06";}
function residFactor(S,table,f,b){if(b==null)return 1;const x=S.resid[table][f]?.[b];return x?clamp((x.y+FIXED.residualPseudo)/(x.m+FIXED.residualPseudo)):1;}
function residAdd(S,table,f,b,y,m){if(b==null)return;const t=S.resid[table][f]??={};const x=t[b]??={y:0,m:0};x.y+=y;x.m+=m;}
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;

// Base = the title's current published model: KM.predictPlayer (COD/CS2/Valorant listed-map totals) or the per-map
// exponentially weighted rate shrunk to the league (Dota 2 / LoL per-map model).
function basePredict(S,player,oppId,modes){
 if(S.title==="DOTA2"||S.title==="LOL"){const h=S.ew.get(player)??[];if(h.length<FIXED.minPriorMaps||!S.ln)return null;const L=S.lk/S.ln;
  let num=0,den=0;const n=h.length;for(let i=0;i<n;i++){const w=0.5**((n-1-i)/FIXED.ewHalfLife);num+=w*h[i];den+=w;}
  return {mu:(num+FIXED.ewPrior*L)/(den+FIXED.ewPrior),league:L,priorMaps:n};}
 const x=KM.predictPlayer(S.km,S.title,player,oppId,modes);return x.status==="predicted"?{mu:x.mu,league:x.league,priorMaps:x.priorMaps}:null;
}
// Feature context for one player in one upcoming match (prior state only). lineup: teammates in this match when known.
function context(S,{player,teamId,oppId,slots,t,patch,event,lineup,tournament}){
 const c={};
 if(teamId!=null&&oppId!=null){const p=winP(S,teamId,oppId);c.winProb={b:bucketWin(p),p};
  const m=(elo(S,teamId)+elo(S,oppId))/2;c.tier={b:m<1470?"low":m<=1530?"mid":"high"};}
 else c.tier=tournament?{b:LOL_TIER1.test(tournament)?"tier1":"other"}:{b:null};
 if(!c.winProb)c.winProb={b:null};
 // map pool
 if(S.title==="COD"||roundTitle(S.title)){let f=0,ok=0;
  for(const mode of slots){const recent=[...(S.teamMaps.get(teamId)??[]),...(S.teamMaps.get(oppId)??[])].filter(x=>x.mode===mode&&x.map);
   const lg=S.leagueMaps.filter(x=>x.mode===mode&&x.map);if(!lg.length){f+=1;continue;}
   const q=new Map();for(const x of recent)q.set(x.map,(q.get(x.map)??0)+1);const lc=new Map();for(const x of lg)lc.set(x.map,(lc.get(x.map)??0)+1);
   for(const [m,n] of lc)q.set(m,(q.get(m)??0)+2*n/lg.length);const tot=[...q.values()].reduce((s,x)=>s+x,0);
   const all=S.playerAll.get(player+"|"+mode);if(!all||!all.u){f+=1;continue;}const r=all.k/all.u;
   const allLen=mean(lg.map(x=>x.units)),P=roundTitle(S.title)?FIXED.mapPseudoRounds:FIXED.mapPseudoMaps;let slot=0;
   for(const [m,n] of q){const pm=S.playerMap.get(player+"|"+m)??{k:0,u:0};const ratio=(pm.k+P*r)/(pm.u+P)/r;
    const ml=S.mapLen.get(m);const lenF=roundTitle(S.title)&&ml&&allLen?((ml.s+FIXED.mapLengthPseudo*allLen)/(ml.n+FIXED.mapLengthPseudo))/allLen:1;slot+=n/tot*ratio*lenF;}
   f+=slot;ok++;}
  {const raw=ok?f/slots.length:null;c.mapPool={raw,b:raw==null?null:raw<0.95?"<.95":raw<0.99?".95-.99":raw<=1.01?".99-1.01":raw<=1.05?"1.01-1.05":">1.05"};}}
 // role
 const meta=S.playerMeta.get(player);let role=null;
 if(S.title==="VALORANT"||S.title==="DOTA2"){const rs=(meta?.roles??[]).slice(-20).filter(x=>x!=null);if(rs.length){const cnt=new Map();for(const x of rs)cnt.set(x,(cnt.get(x)??0)+1);role=String([...cnt].sort((a,b)=>b[1]-a[1])[0][0]);}}
 else if(S.title!=="LOL"){const sh=(meta?.shares??[]).slice(-20);if(sh.length>=5){const s=mean(sh),team=S.title==="COD"?4:5,mid=1/team;role=s<mid*0.9?"low_share":s>mid*1.1?"high_share":"mid_share";}}
 c.role={b:role};
 // pace
 let pace=null;
 if(S.title==="LOL"){const h=(meta?.minutes??[]).slice(-FIXED.paceRecentMaps);if(h.length>=3&&S.leaguePace.n)pace=mean(h)/(S.leaguePace.s/S.leaguePace.n);}
 else if(S.leaguePace.n){const xs=[...(S.teamPace.get(teamId)??[]).slice(-FIXED.paceRecentMaps),...(S.teamPace.get(oppId)??[]).slice(-FIXED.paceRecentMaps)];
  if(xs.length>=4)pace=mean(xs)/(S.leaguePace.s/S.leaguePace.n);}
 c.pace={b:pace==null?null:bucketPace(pace),ratio:pace};
 // roster / patch / break
 const last=S.playerLast.get(player);let flag="none";
 if(last&&teamId!=null&&last.teamId!=null&&last.teamId!==teamId)flag="new_team";
 else if(lineup&&teamId!=null){const lu=S.teamLineups.get(teamId)??[];const recent=lu.slice(-FIXED.standInRecentMatches);
  if(recent.length>=3&&lineup.some(p=>p!==player&&recent.filter(s=>s.has(p)).length<2))flag="stand_in";}
 if(flag==="none"&&last&&(t-last.t>FIXED.longBreakDays*DAY||(patch!=null&&last.patch!=null&&patch!==last.patch)))flag="break_or_patch";
 c.roster={b:last?flag:null};
 return c;
}
// Factor for every feature, for the single-feature (vs base) and joint (vs all others) tables.
function factors(S,c){
 const single={},joint={};
for(const f of FEATURES){single[f]=residFactor(S,"single",f,c[f]?.b);joint[f]=residFactor(S,"joint",f,c[f]?.b);}
 return {single,joint};
}
function variants(base,fx){
 const out={base};for(const f of FEATURES)out["+"+f]=base*fx.single[f];
 out.all=base*FEATURES.reduce((p,f)=>p*fx.joint[f],1);return out;
}
// Fold one completed match into every state table (after all predictions from earlier state are made).
function foldMatch(S,mt){
 if(S.title!=="DOTA2"&&S.title!=="LOL")KM.fold(S.km,mt,S.title);
 const g=new Map(mt.games.map(x=>[x.gameNum,x]));
 for(const r of mt.rows){
  if(S.title==="DOTA2"||S.title==="LOL"){(S.ew.get(r.player)??S.ew.set(r.player,[]).get(r.player)).push(r.kills);S.lk+=r.kills;S.ln++;}
  const a=S.playerAll.get(r.player+"|"+r.mode)??S.playerAll.set(r.player+"|"+r.mode,{k:0,u:0}).get(r.player+"|"+r.mode);a.k+=r.kills;a.u+=r.units;
  if(r.map){const pm=S.playerMap.get(r.player+"|"+r.map)??S.playerMap.set(r.player+"|"+r.map,{k:0,u:0}).get(r.player+"|"+r.map);pm.k+=r.kills;pm.u+=r.units;}
  const meta=S.playerMeta.get(r.player)??S.playerMeta.set(r.player,{roles:[],shares:[],minutes:[]}).get(r.player);
  if(r.role!=null)meta.roles.push(r.role);
  if(r.teamId!=null){const tk=mt.rows.filter(x=>x.gameNum===r.gameNum&&x.teamId===r.teamId).reduce((s,x)=>s+x.kills,0);if(tk>0)meta.shares.push(r.kills/tk);}
  if(S.title==="LOL"&&finite(r.minutes)){meta.minutes.push(r.minutes);S.leaguePace.s+=r.minutes;S.leaguePace.n++;}
  S.playerLast.set(r.player,{teamId:r.teamId,t:mt.t,patch:mt.patch});
 }
 for(const x of mt.games){
  if(x.team1Id!=null&&x.team2Id!=null){
   if(x.winner===x.team1Id||x.winner===x.team2Id){const p=winP(S,x.team1Id,x.team2Id),s=x.winner===x.team1Id?1:0;
    S.elo.set(x.team1Id,elo(S,x.team1Id)+FIXED.eloK*(s-p));S.elo.set(x.team2Id,elo(S,x.team2Id)-FIXED.eloK*(s-p));}
   const len=roundTitle(S.title)?x.units:S.title==="DOTA2"?x.minutes:mt.rows.filter(r=>r.gameNum===x.gameNum).reduce((s,r)=>s+r.kills,0);
   if(finite(len)&&len>0){for(const tm of [x.team1Id,x.team2Id])(S.teamPace.get(tm)??S.teamPace.set(tm,[]).get(tm)).push(len);S.leaguePace.s+=len;S.leaguePace.n++;}
   const rec={map:x.map,mode:x.mode,units:x.units};
   for(const tm of [x.team1Id,x.team2Id]){const l=S.teamMaps.get(tm)??S.teamMaps.set(tm,[]).get(tm);l.push(rec);if(l.length>FIXED.teamRecentMaps)l.shift();}
   S.leagueMaps.push(rec);if(S.leagueMaps.length>FIXED.leagueRecentMaps)S.leagueMaps.shift();
   if(x.map&&roundTitle(S.title)&&finite(x.units)){const ml=S.mapLen.get(x.map)??S.mapLen.set(x.map,{s:0,n:0}).get(x.map);ml.s+=x.units;ml.n++;}}
 }
 for(const tm of new Set(mt.rows.map(r=>r.teamId).filter(x=>x!=null))){const l=S.teamLineups.get(tm)??S.teamLineups.set(tm,[]).get(tm);l.push(new Set(mt.rows.filter(r=>r.teamId===tm).map(r=>r.player)));if(l.length>10)l.shift();}
 void g;
}
// Prediction targets in one match: each player's listed-maps total (all listed maps played) or, for per-map titles, each map.
function targets(mt){
 const K=FIXED.listedMaps[mt.title],out=[];
 if(K===1){for(const r of mt.rows)out.push({player:r.player,teamId:r.teamId,oppId:r.oppId,modes:[r.mode],y:r.kills,tournament:r.tournament??null,gameNum:r.gameNum});return out;}
 const first=mt.games.slice(0,K);if(first.length<K||first.some((g,j)=>g.gameNum!==j+1))return out;
 const by=new Map();for(const r of mt.rows)if(r.gameNum<=K){const p=by.get(r.player)??by.set(r.player,{player:r.player,teamId:r.teamId,oppId:r.oppId,maps:new Set(),y:0}).get(r.player);p.maps.add(r.gameNum);p.y+=r.kills;}
 for(const p of by.values())if(p.maps.size===K)out.push({...p,modes:first.map(g=>g.mode)});
 return out;
}
const NAMES=()=>["base",...FEATURES.map(f=>"+"+f),"all"];
// Answer pending replay queries from the current (strictly earlier) state.
function answer(S,q,alphas){
 const b=basePredict(S,q.player,q.oppId,q.modes);if(!b)return {status:"insufficient_history"};
 const c=context(S,{player:q.player,teamId:q.teamId,oppId:q.oppId,slots:q.modes,t:q.t,patch:null,lineup:null,tournament:null});
 const v=variants(b.mu,factors(S,c));return {status:"forecast",mu:v,alpha:Object.fromEntries(Object.keys(v).map(k=>[k,alphas[k].get()])),buckets:Object.fromEntries(FEATURES.map(f=>[f,c[f]?.b??null]))};
}
// Rolling-origin backtest with ablation; optional replay queries ({t,player,teamId,oppId,modes,...}) answered as of q.t
// using only matches that started at least replayLagHours before q.t.
function backtest(matches,title,{warmupShare=0.3,seed=17,queries=[],replayLagHours=6}={}){
 const S=newState(title),names=NAMES(),preds=Object.fromEntries(names.map(n=>[n,[]])),alphas=Object.fromEntries(names.map(n=>[n,KM.makeAlpha()]));
 const byTier={},warm=Math.floor(matches.length*warmupShare);let skipped=0;
 const qs=[...queries].sort((a,b)=>a.t-b.t);let qi=0;const answers=[];
 // Batches: one match, or all matches on one date for date-only sources.
 for(let i=0;i<matches.length;){let j=i+1;if(matches[i].batchByDate)while(j<matches.length&&matches[j].t===matches[i].t)j++;
  const batch=matches.slice(i,j);
  while(qi<qs.length&&qs[qi].t-replayLagHours*3600000<=batch[0].t){answers.push({q:qs[qi],r:answer(S,qs[qi],alphas)});qi++;}
  const pending=[];
  for(const mt of batch)for(const x of targets(mt)){
   const b=basePredict(S,x.player,x.oppId,x.modes);if(!b){skipped++;continue;}
   const lineup=x.teamId!=null?mt.rows.filter(r=>r.teamId===x.teamId).map(r=>r.player):null;
   const c=context(S,{player:x.player,teamId:x.teamId,oppId:x.oppId,slots:x.modes,t:mt.t,patch:mt.patch,event:mt.event,lineup:[...new Set(lineup??[])],tournament:x.tournament});
   const fx=factors(S,c),v=variants(b.mu,fx);pending.push({x,c,fx,v,b});
   if(i>=warm){const row={matchId:mt.matchId,y:x.y,line:Math.floor(b.mu)+0.5};
    for(const n of names){const mu=Math.max(0.05,v[n]);preds[n].push({...row,mu,alpha:alphas[n].get(),tier:c.tier?.b??"na"});}}
  }
  // Outcomes become known: update residual tables and dispersion (after every prediction in the batch).
  for(const p of pending){const y=p.x.y;
   for(const f of FEATURES){const bk=p.c[f]?.b;residAdd(S,"single",f,bk,y,p.b.mu);residAdd(S,"joint",f,bk,y,p.v.all/p.fx.joint[f]);}}
  for(const n of names){for(const p of pending)alphas[n].add(p.x.y,Math.max(0.05,p.v[n]));}
  for(const mt of batch)foldMatch(S,mt);
  i=j;
 }
 while(qi<qs.length){answers.push({q:qs[qi],r:answer(S,qs[qi],alphas)});qi++;}
 // Note: the line is base-centered (floor(base)+0.5), a proxy for a line set from the current model, not a market line.
 const metrics=Object.fromEntries(names.map(n=>[n,KM.metrics(preds[n])]));
 const vsBase=Object.fromEntries(names.filter(n=>n!=="base").map(n=>[n,KM.bootstrapGain({model:preds[n],recentAverage:preds.base},seed)]));
 for(const t of new Set(preds.base.map(x=>x.tier))){const idx=preds.base.map((x,k)=>x.tier===t?k:-1).filter(k=>k>=0);
  byTier[t]={base:KM.metrics(idx.map(k=>preds.base[k])),all:KM.metrics(idx.map(k=>preds.all[k])),allVsBase:KM.bootstrapGain({model:idx.map(k=>preds.all[k]),recentAverage:idx.map(k=>preds.base[k])},seed)};}
 const residualTables=Object.fromEntries(FEATURES.map(f=>[f,Object.fromEntries(Object.entries(S.resid.single[f]??{}).map(([b,x])=>[b,{factor:Math.round(clamp((x.y+FIXED.residualPseudo)/(x.m+FIXED.residualPseudo))*1e4)/1e4,expectedKills:Math.round(x.m)}]))]));
 return {title,matches:matches.length,warmupMatches:warm,evaluatedMatches:new Set(preds.base.map(x=>x.matchId)).size,skippedInsufficientHistory:skipped,
  metrics,vsBase,byTier,residualTables,answers};
}
// Promotion rule (fixed in advance): a feature is a candidate only when its match-clustered 95% interval for the
// log-score gain over the current model is entirely above zero AND its proxy-line Brier is not worse. Never auto-applied.
function verdicts(r){
 const out={};for(const [n,g] of Object.entries(r.vsBase??{})){const m=r.metrics[n],b=r.metrics.base;
  out[n]=!g?"insufficient":g.ci95[0]>0&&m.proxyLineBrier<=b.proxyLineBrier?"beats_current_model":g.ci95[1]<0?"worse_than_current_model":"no_clear_difference";}
 return out;
}
// Graded offer replay: Brier/log loss on graded non-push rows for the frozen model and every challenger variant.
function scoreReplay(answers){
 const names=NAMES(),acc={frozenModel:{n:0,brier:0,logLoss:0,correct:0}};for(const n of names)acc[n]={n:0,brier:0,logLoss:0,correct:0};
 let rows=0,noHistory=0,higherRate=0;
 const add=(s,p,y)=>{p=Math.min(0.999,Math.max(0.001,p));s.n++;s.brier+=(p-y)**2;s.logLoss-=y?Math.log(p):Math.log(1-p);if((p>=0.5)===(y===1))s.correct++;};
 for(const {q,r} of answers){if(q.outcome!=="higher"&&q.outcome!=="lower")continue;const y=q.outcome==="higher"?1:0;
  const fm=q.frozen;if(!fm||!finite(fm.pHigher)||!finite(fm.pLower))continue;
  if(r.status!=="forecast"){noHistory++;continue;}rows++;higherRate+=y;
  add(acc.frozenModel,fm.pHigher/(fm.pHigher+fm.pLower),y);
  for(const n of names){const s=sides(r.mu[n],r.alpha[n],q.line);add(acc[n],s.pHigher/(s.pHigher+s.pLower),y);}}
 const rd=v=>Math.round(v*1e4)/1e4;
 for(const s of Object.values(acc)){if(s.n){s.brier=rd(s.brier/s.n);s.logLoss=rd(s.logLoss/s.n);s.hitRate=rd(s.correct/s.n);}delete s.correct;}
 return {gradedNonPushRows:rows,noHistory,higherRate:rows?rd(higherRate/rows):null,scores:acc};
}
function sides(mu,alpha,line){
 const m=Math.max(0.05,mu);
 if(Number.isInteger(line)){const under=line>0?KM.cdf(line-1,m,alpha):0,push=Math.exp(KM.logPmf(line,m,alpha));return {pHigher:Math.max(0,1-under-push),pLower:under,pPush:push};}
 const under=KM.cdf(Math.floor(line),m,alpha);return {pHigher:Math.max(0,1-under),pLower:under,pPush:0};
}
function validatePublic(x){
 if(x?.kind!==KIND||x.researchOnly!==true||x.modelApproved!==false||x.promotionEligible!==false||x.paidRequests!==0||
  /"(matchId|playerId|player|teamId|oppId|playerTag|offerKey|projectionId)"/.test(JSON.stringify(x)))throw Error("esports_edge_challenger_contract");
 return true;
}
module.exports={KIND,FEATURES,FIXED,VAL_ROLE,fromKillModelDocs,cs2DocsFromRecords,fromOpenDota,fromGolgg,newState,context,foldMatch,targets,backtest,verdicts,scoreReplay,sides,validatePublic};
