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
function predict(all,team,startAt,{r}={}){
 const hist=all.filter(s=>dt(s.startAt)<dt(startAt)-3600000);
 const own=hist.filter(s=>s.team===team);if(!own.length)return null;
 r??=rates(hist);
 const prev=own.at(-1),ctx=dt(startAt)-dt(prev.startAt)<=30*3600000?"b2b":"rest",q=ctx==="b2b"?r.b2b:r.rest;
 const last=own.slice(-20),share=new Map();for(const s of last)share.set(s.playerId,(share.get(s.playerId)??0)+1);
 const others=[...share].filter(([p])=>p!==prev.playerId),tot=others.reduce((x,[,n])=>x+n,0);
 const names=new Map(own.map(s=>[s.playerId,s.name]));
 const out=[{playerId:prev.playerId,name:names.get(prev.playerId),p:others.length?q:1}];
 for(const [p,n] of others)out.push({playerId:p,name:names.get(p),p:(1-q)*n/tot});
 return {team,startAt,context:ctx,previousStarter:prev.playerId,goalies:out.sort((a,b)=>b.p-a.p)};
}
function backtest(all,{warmup=200}={}){
 let n=0,ll=0,b=0,top=0;
 for(let i=warmup;i<all.length;i++){const s=all[i],f=predict(all.slice(0,i),s.team,s.startAt);if(!f)continue;
  const p=f.goalies.find(g=>g.playerId===s.playerId)?.p??0;n++;ll+=-Math.log(Math.max(p,0.01));b+=(1-p)**2;if(f.goalies[0].playerId===s.playerId)top++;}
 return n?{games:n,logLoss:Math.round(ll/n*1e4)/1e4,starterBrier:Math.round(b/n*1e4)/1e4,topPickAccuracy:Math.round(top/n*1e4)/1e4}:null;
}
module.exports={starts,rates,predict,backtest};
