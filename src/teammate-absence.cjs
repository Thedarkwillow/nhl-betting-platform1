"use strict";
// Teammate-absence context (research only; not a model input). When a teammate is reported out, compare the
// player's results in earlier games that teammate did not appear in vs games he did, for the same team.
// "Did not appear" means absent from the official box score of a game the team played, inside the span the
// teammate was on that team (between his first and last appearance there). Players who never appear in history
// are not counted as absent anywhere. Official finals only; nothing after the decision clock.
const dt=Date.parse;
const OUT=/^(out|inactive|doubtful|news_ruled_out)$/i,UNSURE=/questionable|day.to.day|game.time/i;
function index(history){
 const byPlayer=new Map(),teamGames=new Map(),appear=new Map();
 for(const h of history){if(!h.team)continue;
  const pk=h.playerId+"|"+h.market;(byPlayer.get(pk)??byPlayer.set(pk,new Map()).get(pk)).set(h.eventId,h);
  const tg=teamGames.get(h.team)??teamGames.set(h.team,new Map()).get(h.team);tg.set(h.eventId,h.startAt);
  const ak=h.playerId+"|"+h.team;(appear.get(ak)??appear.set(ak,new Set()).get(ak)).add(h.eventId);}
 return {byPlayer,teamGames,appear};
}
function split(ix,{playerId,team,market,line,teammateId,before,lookback=82}){
 const games=[...(ix.teamGames.get(team)??new Map())].filter(([,s])=>dt(s)<dt(before)).sort((a,b)=>dt(b[1])-dt(a[1])).slice(0,lookback);
 const mate=ix.appear.get(teammateId+"|"+team);if(!mate||!games.length)return null;
 const times=games.filter(([e])=>mate.has(e)).map(([,s])=>dt(s));if(!times.length)return null;
 const lo=Math.min(...times);
 const own=ix.byPlayer.get(playerId+"|"+market);if(!own)return null;
 const w=[],wo=[];
 for(const [e,s] of games){const r=own.get(e);if(!r)continue;const t=dt(s);if(t<lo)continue;
  // After his last appearance still counts as without: he is on the team's current availability report.
  if(mate.has(e))w.push(r.value);else wo.push(r.value);}
 const stat=a=>a.length?{n:a.length,mean:Math.round(a.reduce((x,y)=>x+y,0)/a.length*100)/100,higher:a.filter(v=>v>line).length,lower:a.filter(v=>v<line).length}:{n:0};
 const W=stat(w),WO=stat(wo),hr=x=>x.n&&(x.higher+x.lower)?x.higher/(x.higher+x.lower):null;
 return {withTeammate:W,withoutTeammate:WO,deltaMean:W.n&&WO.n?Math.round((WO.mean-W.mean)*100)/100:null,
  higherRateWith:hr(W),higherRateWithout:hr(WO)};
}
// For one open pick: every rostered teammate with an out-type (or uncertain) status at decision time.
function impact(ix,pick,teammates,before){
 const out=[];
 for(const m of teammates){if(String(m.playerId)===String(pick.playerId))continue;
  const kind=OUT.test(m.status)?"out":UNSURE.test(m.status)?"uncertain":null;if(!kind)continue;
  const s=split(ix,{playerId:String(pick.playerId),team:pick.team,market:pick.market,line:pick.line,teammateId:String(m.playerId),before});
  if(!s||s.withoutTeammate.n<3||s.withTeammate.n<3)continue;
  out.push({teammateStatus:m.status,kind,...s});}
 const strongest=out.filter(x=>x.kind==="out"&&x.withoutTeammate.n>=5&&x.higherRateWith!=null&&x.higherRateWithout!=null)
  .sort((a,b)=>Math.abs(b.higherRateWithout-b.higherRateWith)-Math.abs(a.higherRateWithout-a.higherRateWith))[0];
 const shift=strongest&&Math.abs(strongest.higherRateWithout-strongest.higherRateWith)>=0.15?(strongest.higherRateWithout>strongest.higherRateWith?"higher":"lower"):null;
 return {teammatesOut:out.filter(x=>x.kind==="out").length,teammatesUncertain:out.filter(x=>x.kind==="uncertain").length,
  shift,withoutTeammateHigherRate:strongest?.higherRateWithout??null,splits:out.slice(0,4)};
}
module.exports={index,split,impact,OUT,UNSURE};
