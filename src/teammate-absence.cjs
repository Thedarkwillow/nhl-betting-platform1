"use strict";
// Teammate-absence context v2 (research only; not a model input).
// For a pick and each rostered teammate with an out-type or uncertain status:
//  - with/without splits of the player's results for the same team and market, from official finals only;
//    "without" = the team played and the teammate is absent from the official box score, inside his span on the team;
//  - workload decomposition (minutes / ice minutes / targets etc.): volume with vs without and per-unit rate,
//    so a change can be attributed to opportunity or efficiency;
//  - shrinkage: the without-rate is shrunk toward the with-rate with a beta prior (strength 8 games), Wilson 95%
//    intervals on both, and a two-proportion z-test;
//  - selection: when several teammates are out, p-values get a Holm correction before any shift is flagged;
//  - new vs established absence: a teammate who has missed the team's last 3+ games (NFL 2+) is "established";
//    the player's recent games already reflect it, so it is reported but never flagged (no double counting);
//  - joint absence: games where every currently-out teammate was absent together vs all present.
const dt=Date.parse;
const OUT=/^(out|inactive|doubtful|news_ruled_out)$/i,UNSURE=/questionable|day.to.day|game.time/i;
const r4=x=>x==null?null:Math.round(x*1e4)/1e4;
function wilson(k,n){if(!n)return null;const z=1.96,p=k/n,d=1+z*z/n,c=(p+z*z/(2*n))/d,h=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;return [r4(c-h),r4(c+h)];}
function pTwo(k1,n1,k2,n2){if(!n1||!n2)return 1;const p=(k1+k2)/(n1+n2),se=Math.sqrt(p*(1-p)*(1/n1+1/n2));if(!se)return 1;
 const z=Math.abs(k1/n1-k2/n2)/se,t=1/(1+0.2316419*z),q=0.3989423*Math.exp(-z*z/2)*t*(0.3193815+t*(-0.3565638+t*(1.781478+t*(-1.821256+t*1.330274))));return 2*q;}
function index(history){
 const byPlayer=new Map(),teamGames=new Map(),appear=new Map();
 for(const h of history){if(!h.team)continue;
  const pk=h.playerId+"|"+h.market;(byPlayer.get(pk)??byPlayer.set(pk,new Map()).get(pk)).set(h.eventId,h);
  (teamGames.get(h.team)??teamGames.set(h.team,new Map()).get(h.team)).set(h.eventId,h.startAt);
  const ak=h.playerId+"|"+h.team;(appear.get(ak)??appear.set(ak,new Set()).get(ak)).add(h.eventId);}
 return {byPlayer,teamGames,appear};
}
function games(ix,team,before,lookback=82){return [...(ix.teamGames.get(team)??new Map())].filter(([,s])=>dt(s)<dt(before)).sort((a,b)=>dt(b[1])-dt(a[1])).slice(0,lookback);}
// Consecutive most recent team games the teammate did not appear in.
function missedStreak(ix,team,mateId,before){const m=ix.appear.get(mateId+"|"+team);if(!m)return null;let n=0;for(const [e] of games(ix,team,before)){if(m.has(e))break;n++;}return n;}
function bucket(rows,line){
 const v=rows.map(r=>r.value),w=rows.map(r=>r.workload?.value).filter(Number.isFinite);
 const higher=v.filter(x=>x>line).length,lower=v.filter(x=>x<line).length,mean=v.length?v.reduce((a,b)=>a+b,0)/v.length:null;
 const wm=w.length?w.reduce((a,b)=>a+b,0)/w.length:null;
 return {n:v.length,mean:mean==null?null:Math.round(mean*100)/100,higher,lower,higherRate:higher+lower?r4(higher/(higher+lower)):null,ci95:wilson(higher,higher+lower),
  workload:wm==null?null:{unit:rows.find(r=>r.workload)?.workload.unit,mean:Math.round(wm*100)/100,perUnit:wm?Math.round(mean/wm*1000)/1000:null}};
}
function split(ix,{playerId,team,market,line,mates,before}){
 const sets=mates.map(id=>ix.appear.get(id+"|"+team));if(sets.some(s=>!s))return null;
 const gs=games(ix,team,before),own=ix.byPlayer.get(playerId+"|"+market);if(!own||!gs.length)return null;
 // Span: from the latest first-appearance among the teammates (each must have been on the team).
 const lo=Math.max(...sets.map(s=>Math.min(...gs.filter(([e])=>s.has(e)).map(([,t])=>dt(t)).concat([Infinity]))));if(!Number.isFinite(lo))return null;
 const w=[],wo=[];
 for(const [e,s] of gs){const r=own.get(e);if(!r||dt(s)<lo)continue;const present=sets.map(x=>x.has(e));
  if(present.every(Boolean))w.push(r);else if(present.every(x=>!x))wo.push(r);}
 const W=bucket(w,line),WO=bucket(wo,line);
 // Shrink the without-rate toward the with-rate (beta prior worth 8 games).
 const k=8,nWo=WO.higher+WO.lower,shrunk=W.higherRate!=null&&nWo?r4((WO.higher+k*W.higherRate)/(nWo+k)):null;
 return {withTeammate:W,withoutTeammate:WO,shrunkHigherRateWithout:shrunk,deltaMean:W.n&&WO.n?Math.round((WO.mean-W.mean)*100)/100:null,
  pValue:r4(pTwo(WO.higher,nWo,W.higher,W.higher+W.lower)),
  driver:W.workload&&WO.workload&&W.workload.mean&&WO.workload.mean?{volumeChange:r4(WO.workload.mean/W.workload.mean-1),rateChange:W.workload.perUnit?r4(WO.workload.perUnit/W.workload.perUnit-1):null}:null};
}
function impact(ix,pick,teammates,before){
 const cand=[];
 for(const m of teammates){if(String(m.playerId)===String(pick.playerId))continue;
  const kind=OUT.test(m.status)?"out":UNSURE.test(m.status)?"uncertain":null;if(!kind)continue;
  const streak=missedStreak(ix,pick.team,String(m.playerId),before),est=streak!=null&&streak>=(pick.sport==="NFL"?2:3);
  const s=split(ix,{playerId:String(pick.playerId),team:pick.team,market:pick.market,line:pick.line,mates:[String(m.playerId)],before});
  if(!s||s.withoutTeammate.n<3||s.withTeammate.n<3)continue;
  cand.push({teammateStatus:m.status,kind,absence:est?"established":"new",missedStreak:streak,...s});}
 // Holm correction across the new out-type absences tested for this pick.
 const tested=cand.filter(x=>x.kind==="out"&&x.absence==="new").sort((a,b)=>a.pValue-b.pValue);
 tested.forEach((x,i)=>{x.holmP=r4(Math.min(1,Math.max(...tested.slice(0,i+1).map((y,j)=>y.pValue*(tested.length-j)))));});
 const flag=tested.find(x=>x.holmP<0.1&&x.withoutTeammate.n>=5&&x.shrunkHigherRateWithout!=null&&Math.abs(x.shrunkHigherRateWithout-x.withTeammate.higherRate)>=0.1);
 const outIds=teammates.filter(m=>OUT.test(m.status)&&String(m.playerId)!==String(pick.playerId)).map(m=>String(m.playerId));
 const joint=outIds.length>1?split(ix,{playerId:String(pick.playerId),team:pick.team,market:pick.market,line:pick.line,mates:outIds,before}):null;
 return {teammatesOut:cand.filter(x=>x.kind==="out").length,newAbsences:tested.length,establishedAbsences:cand.filter(x=>x.absence==="established").length,
  teammatesUncertain:cand.filter(x=>x.kind==="uncertain").length,
  shift:flag?(flag.shrunkHigherRateWithout>flag.withTeammate.higherRate?"higher":"lower"):null,
  withoutTeammateHigherRate:flag?.shrunkHigherRateWithout??null,flagged:flag?{holmP:flag.holmP,withoutGames:flag.withoutTeammate.n,driver:flag.driver}:null,
  joint:joint&&joint.withoutTeammate.n?{teammates:outIds.length,withoutAllGames:joint.withoutTeammate.n,shrunkHigherRateWithout:joint.shrunkHigherRateWithout,withAllHigherRate:joint.withTeammate.higherRate}:null,
  splits:cand.slice(0,4)};
}
module.exports={index,games,split,impact,missedStreak,wilson,pTwo,OUT,UNSURE};
