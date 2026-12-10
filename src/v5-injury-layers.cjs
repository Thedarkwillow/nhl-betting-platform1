"use strict";
// V5 injury and workload layers (research; used only through weights validated on earlier slates).
// Target-game availability comes ONLY from a timestamped pregame source (official NBA injury report read before
// tip-off, or our own archived snapshots). Box scores are used only to learn, from earlier games, how absences moved
// minutes and production — never to decide who was available in the game being forecast.
const T=require("./teammate-absence.cjs");
const dt=Date.parse,finite=Number.isFinite;
const norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N} ]/gu,"").replace(/\s+/g," ").trim();
// Empirical P(misses game | official status), learned from earlier reports matched to official box appearances.
function statusMissRates(pairs){const m={};for(const {status,appeared} of pairs){const k=String(status).toLowerCase(),x=m[k]??={n:0,missed:0};x.n++;if(!appeared)x.missed++;}
 return Object.fromEntries(Object.entries(m).map(([k,x])=>[k,{n:x.n,missRate:(x.missed+1)/(x.n+2)}]));}
// Minutes-based redistribution for one player given teammates out (joint when several): expected minutes shift
// from the with/without split (shrunk toward 0 by sample size), production per minute from the player's recent games.
function redistribution(ix,{playerId,team,market,line,outIds,before},why={}){
 if(!outIds.length){why.reason="no_absence";return null;}
 const s=T.split(ix,{playerId:String(playerId),team,market,line,mates:outIds.map(String),before});
 if(!s){why.reason="no_split";return null;}if(s.withoutTeammate.n<3){why.reason="fewer_than_3_games_without";return null;}if(s.withTeammate.n<3){why.reason="fewer_than_3_games_with";return null;}
 if(!s.withTeammate.workload||!s.withoutTeammate.workload){why.reason="no_workload_measure";return null;}
 const k=8,nW=s.withoutTeammate.n,delta=(s.withoutTeammate.workload.mean-s.withTeammate.workload.mean)*nW/(nW+k);
 const own=[...(ix.byPlayer.get(String(playerId)+"|"+market)?.values()??[])].filter(r=>dt(r.startAt)<dt(before)&&finite(r.workload?.value)&&r.workload.value>0).sort((a,b)=>dt(b.startAt)-dt(a.startAt)).slice(0,20);
 if(own.length<10){why.reason="fewer_than_10_own_workload_games";return null;}
 const base=own.reduce((x,r)=>x+r.workload.value,0)/own.length,expected=Math.max(0,base+delta);
 // Production per unit of workload can also change (more usage): shrunk ratio of per-unit rates.
 const rw=s.withTeammate.workload.perUnit,rwo=s.withoutTeammate.workload.perUnit,rate=rw>0&&finite(rwo)?1+(rwo/rw-1)*nW/(nW+k):1;
 const proj=own.map(r=>r.value/r.workload.value*expected*rate),over=proj.filter(v=>v>line).length,under=proj.filter(v=>v<line).length;
 return {p:(over+1)/(over+under+2),workloadDelta:Math.round(delta*100)/100,expectedWorkload:Math.round(expected*100)/100,rateFactor:Math.round(rate*1000)/1000,withoutGames:nW,joint:outIds.length>1};
}
// Opponent absence: how this market's production by players facing the opponent changed when the absent opponent
// player did not appear (earlier games only), as a ratio applied to the player's recent per-game values.
function opponentEffect(ix,history,{playerId,opponent,market,line,outIds,before},why={}){
 if(!outIds.length){why.reason="no_absence";return null;}
 const games=[...(ix.teamGames.get(opponent)??new Map())].filter(([,s])=>dt(s)<dt(before));if(games.length<10){why.reason="fewer_than_10_opponent_games";return null;}
 const sets=outIds.map(id=>ix.appear.get(String(id)+"|"+opponent)).filter(Boolean);if(!sets.length){why.reason="absent_player_no_appearance_history";return null;}
 const facing=new Map();for(const h of history)if(h.market===market&&h.opponent===opponent&&dt(h.startAt)<dt(before))(facing.get(h.eventId)??facing.set(h.eventId,[]).get(h.eventId)).push(h.value);
 const w=[],wo=[];for(const [e] of games){const v=facing.get(e);if(!v)continue;const tot=v.reduce((a,b)=>a+b,0);if(sets.every(s=>s.has(e)))w.push(tot);else if(sets.every(s=>!s.has(e)))wo.push(tot);}
 if(w.length<5){why.reason="fewer_than_5_games_with_absent_player";return null;}if(wo.length<3){why.reason="fewer_than_3_games_without_absent_player";return null;}
 const mw=w.reduce((a,b)=>a+b,0)/w.length,mwo=wo.reduce((a,b)=>a+b,0)/wo.length;if(!(mw>0)){why.reason="zero_market_baseline";return null;}
 const ratio=1+(mwo/mw-1)*wo.length/(wo.length+8);
 const own=[...(ix.byPlayer.get(String(playerId)+"|"+market)?.values()??[])].filter(r=>dt(r.startAt)<dt(before)).sort((a,b)=>dt(b.startAt)-dt(a.startAt)).slice(0,20);
 if(own.length<10){why.reason="fewer_than_10_own_games";return null;}
 const proj=own.map(r=>r.value*ratio),over=proj.filter(v=>v>line).length,under=proj.filter(v=>v<line).length;
 return {p:(over+1)/(over+under+2),ratio:Math.round(ratio*1000)/1000,withoutGames:wo.length};
}
// Questionable teammates: mix the full plays / sits forecasts by the empirical miss rate (never average projections).
function questionableMixture(pPlays,pSits,missRate){return finite(pPlays)&&finite(pSits)&&finite(missRate)?missRate*pSits+(1-missRate)*pPlays:null;}
function namesIndex(docs){const m=new Map();for(const d of docs??[])for(const p of d.players??[])if(p.playerId&&(p.name??p.player)){const k=(p.team??"")+"|"+norm(p.name??p.player);const s=m.get(k)??m.set(k,new Set()).get(k);s.add(String(p.playerId));}
 return (team,name)=>{const s=m.get(team+"|"+norm(name));return s?.size===1?[...s][0]:null;};}
module.exports={statusMissRates,redistribution,opponentEffect,questionableMixture,namesIndex,norm};
