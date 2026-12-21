"use strict";
// Box-score foul research only: personal fouls and explicitly recorded drawn fouls.
// No inferred matchup assignments, pick-and-roll tags, player ejection or live adjustment.
const dt=Date.parse,hash=x=>/^[a-f0-9]{64}$/.test(x??""),count=x=>Number.isSafeInteger(x)&&x>=0;
const minute=x=>{if(typeof x!=="string")return null;const a=/^PT(\d{1,2})M([0-5]?\d(?:\.\d+)?)S$/.exec(x),b=/^(\d{1,2}):([0-5]\d)$/.exec(x),v=a??b;return v?Number(v[1])+Number(v[2])/60:null;};
function parse(game,proof){
 const {eventId,startAt,readbackAt,officialDigest,independentDigest,rows:independent}=proof;
 if(!hash(officialDigest)||!hash(independentDigest)||String(game?.gameId)!==String(eventId)||game.gameStatus!==3||dt(game.gameTimeUTC)!==dt(startAt)||!(dt(startAt)<dt(readbackAt))||!Array.isArray(independent)||!independent.length)throw Error("nba_foul_final_identity");
 const seen=new Set(),out=[];
 for(const side of ["home","away"]){const team=game[side+"Team"],other=game[(side==="home"?"away":"home")+"Team"],f=team?.statistics;
  if(!team?.teamTricode||!other?.teamTricode||team.teamTricode===other.teamTricode||!count(team.score)||!count(f?.foulsPersonal)||!Array.isArray(team.players))throw Error("nba_foul_team_contract");
  let personal=0,drawn=0,allDrawn=true,points=0;
  for(const p of team.players){const id=String(p.personId),s=p.statistics,mins=minute(s?.minutes);if(!/^\d+$/.test(id)||seen.has(id)||mins===null||!count(s?.foulsPersonal)||!count(s?.points))throw Error("nba_foul_player_contract");seen.add(id);personal+=s.foulsPersonal;points+=s.points;
   if(count(s.foulsDrawn))drawn+=s.foulsDrawn;else allDrawn=false;
   if(mins===0){if(s.foulsPersonal!==0||s.points!==0)throw Error("nba_foul_nonparticipant");continue;}
   const verified=independent.filter(r=>String(r.playerId)===id&&r.team===team.teamTricode&&r.opponent===other.teamTricode&&r.home===(side==="home")&&r.appeared===true&&r.identityVerified===true&&r.officialGameFinalVerified===true&&r.points===s.points&&Number.isFinite(r.minutes)&&Math.abs(r.minutes-mins)<=1/60+1e-9);
   if(verified.length!==1)throw Error("nba_foul_independent_roster");
   out.push({playerId:id,team:team.teamTricode,opponent:other.teamTricode,minutes:mins,personalFouls:s.foulsPersonal,foulsDrawn:count(s.foulsDrawn)?s.foulsDrawn:null,eventId:String(eventId),startAt,readbackAt});
  }
  if(personal!==f.foulsPersonal||points!==team.score||allDrawn&&count(f.foulsDrawn)&&drawn!==f.foulsDrawn)throw Error("nba_foul_box_totals");
  if(!allDrawn||!count(f.foulsDrawn))for(const p of out.filter(r=>r.team===team.teamTricode))p.foulsDrawn=null;
  if(independent.filter(r=>r.team===team.teamTricode&&r.appeared===true).length!==out.filter(r=>r.team===team.teamTricode).length)throw Error("nba_foul_incomplete_roster");
 }
 return {kind:"nba_official_foul_context_research_v1",eventId:String(eventId),startAt,readbackAt,officialDigest,independentDigest,rows:out,researchOnly:true};
}
function rates(packets,{playerId,team,asOf,eventId,minimumGames=5}){
 const by=new Map(),conflict=new Set();for(const p of packets){if(p.kind!=="nba_official_foul_context_research_v1"||!hash(p.officialDigest)||!hash(p.independentDigest)||p.eventId===String(eventId)||!(dt(p.startAt)<dt(p.readbackAt)&&dt(p.readbackAt)<dt(asOf)))continue;
  const x=p.rows.filter(r=>r.playerId===String(playerId)&&r.team===team);if(x.length!==1)continue;const r=x[0],old=by.get(p.eventId);if(old&&JSON.stringify(old)!==JSON.stringify(r))conflict.add(p.eventId);else by.set(p.eventId,r);}
 const rs=[...by.entries()].filter(([k])=>!conflict.has(k)).map(([,r])=>r).sort((a,b)=>dt(b.startAt)-dt(a.startAt)).slice(0,20);
 if(rs.length<minimumGames||rs.some(r=>!(r.minutes>0)||!count(r.personalFouls)))return null;
 const mins=rs.reduce((s,x)=>s+x.minutes,0),drawn=rs.every(r=>count(r.foulsDrawn));return {games:rs.length,minutes:mins,personalFoulsPer36:36*rs.reduce((s,x)=>s+x.personalFouls,0)/mins,foulsDrawnPer36:drawn?36*rs.reduce((s,x)=>s+x.foulsDrawn,0)/mins:null,researchOnly:true};
}
module.exports={parse,rates,minute};
