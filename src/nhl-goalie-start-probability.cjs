"use strict";
// Probabilistic NHL starting goalie (research context feed; not a model input until the v4 lane adopts it).
// From official NHL per-game goalie rows (who started each team game), estimate for an upcoming game:
//   P(previous starter starts again) = league rate learned from earlier games, separately for back-to-backs
//   (team played within 30 hours) and rested games; the remaining mass is split over the team's other
//   recent starters by their share of the last 20 starts. A reported Confirmed starter overrides the estimate.
const dt=Date.parse;
function starts(rows){
 const m=new Map();
 for(const r of rows){if(r.gamesStarted!==1||!r.gameId||!r.teamAbbrev||!r.playerId)continue;
  const k=r.gameId+"|"+r.teamAbbrev;if(m.has(k)){m.set(k,null);continue;}
  m.set(k,{gameId:String(r.gameId),team:r.teamAbbrev,playerId:String(r.playerId),name:r.goalieFullName??null,startAt:r.startAt??(r.gameDate+"T23:00:00Z")});}
 return [...m.values()].filter(Boolean).sort((a,b)=>dt(a.startAt)-dt(b.startAt));
}
function rates(hist){
 // Learned from games strictly before the target: repeat rate of the previous starter, by rest context.
 const by=new Map(),c={b2b:[0,0],rest:[0,0]};
 for(const s of hist){const prev=by.get(s.team);if(prev){const k=dt(s.startAt)-dt(prev.startAt)<=30*3600000?"b2b":"rest";c[k][1]++;if(prev.playerId===s.playerId)c[k][0]++;}by.set(s.team,s);}
 // Light prior toward league-typical values so early-season rates are stable.
 return {b2b:(c.b2b[0]+2)/(c.b2b[1]+8),rest:(c.rest[0]+7)/(c.rest[1]+10),n:c};
}
// Variants: "repeat" (rest-context repeat rate + shares), "share10" (share of last 10 starts),
// "blend" (mean of the two). The variant with the best backtest log-loss on earlier games is used.
function predict(all,team,startAt,{r,variant="blend"}={}){
 const hist=all.filter(s=>dt(s.startAt)<dt(startAt)-3600000);
 const own=hist.filter(s=>s.team===team);if(!own.length)return null;
 const names=new Map(own.map(s=>[s.playerId,s.name])),prev=own.at(-1),ctx=dt(startAt)-dt(prev.startAt)<=30*3600000?"b2b":"rest";
 const shareOf=k=>{const m=new Map();for(const s of own.slice(-k))m.set(s.playerId,(m.get(s.playerId)??0)+1);return m;};
 const repeat=()=>{r??=rates(hist);const q=ctx==="b2b"?r.b2b:r.rest,sh=shareOf(20),others=[...sh].filter(([p])=>p!==prev.playerId),tot=others.reduce((x,[,n])=>x+n,0);
  const m=new Map([[prev.playerId,others.length?q:1]]);for(const [p,n] of others)m.set(p,(1-q)*n/tot);return m;};
 const share10=()=>{const sh=shareOf(10),n=[...sh.values()].reduce((x,y)=>x+y,0),m=new Map();for(const [p,c] of sh)m.set(p,c/n);return m;};
 let m;if(variant==="repeat")m=repeat();else if(variant==="share10")m=share10();
 else{const a=repeat(),b=share10();m=new Map();for(const p of new Set([...a.keys(),...b.keys()]))m.set(p,((a.get(p)??0)+(b.get(p)??0))/2);}
 return {team,startAt,context:ctx,variant,previousStarter:prev.playerId,goalies:[...m].map(([playerId,p])=>({playerId,name:names.get(playerId),p})).sort((a,b)=>b.p-a.p)};
}
function backtest(all,{warmup=200,variant="blend"}={}){
 let n=0,ll=0,b=0,top=0;
 for(let i=warmup;i<all.length;i++){const s=all[i],f=predict(all.slice(0,i),s.team,s.startAt,{variant});if(!f)continue;
  const p=f.goalies.find(g=>g.playerId===s.playerId)?.p??0;n++;ll+=-Math.log(Math.max(p,0.01));b+=(1-p)**2;if(f.goalies[0].playerId===s.playerId)top++;}
 return n?{variant,games:n,logLoss:Math.round(ll/n*1e4)/1e4,starterBrier:Math.round(b/n*1e4)/1e4,topPickAccuracy:Math.round(top/n*1e4)/1e4}:null;
}
function choose(all){const bt=["repeat","share10","blend"].map(v=>backtest(all,{variant:v})).filter(Boolean);
 return {variant:bt.length?bt.sort((a,b)=>a.logLoss-b.logLoss)[0].variant:"blend",backtests:bt};}
module.exports={starts,rates,predict,backtest,choose};
