"use strict";
// Power-play / penalty-kill reconstruction from official play-by-play penalty events and official shift records.
// Strength state = penalties currently being served per team (cap 2 each). A team is on the power play when the opponent serves more
// penalties than it does; equal counts (coincidental penalties, offsetting majors) are NOT power plays. Minor penalties end early on a
// power-play goal by the non-penalized team; majors do not. Misconducts and penalty shots do not change strength. Overtime is handled
// by the same net-count rule (3v3 base, so 4v3 / 5v3). Shootouts are excluded. Regulation + OT use concatenated game-elapsed seconds.
const mmss=s=>{const m=/^(\d{1,3}):([0-5]\d)$/.exec(s??"");return m?Number(m[1])*60+Number(m[2]):null;};
const PERIOD_START={1:0,2:1200,3:2400,4:3600};
const elapsed=(period,clock)=>{const t=mmss(clock);return PERIOD_START[period]===undefined||t===null?null:PERIOD_START[period]+t;};
let PAIR=0;
const STRENGTH_TYPES=new Set(["MIN","BEN","MAJ"]);
function penaltyEntries(d){
 const dur=Number(d.duration);if(!STRENGTH_TYPES.has(d.typeCode)||![2,4,5].includes(dur))return [];
 if(d.typeCode==="MAJ"||dur===5)return [{minor:false,remaining:300}];
 return dur===4?[{minor:true,remaining:120,pair:++PAIR},{minor:true,remaining:120,pair:PAIR,second:true}]:[{minor:true,remaining:120}];
}
// plays: official play-by-play list in play order. Returns {segments:[{start,end,diffHome}], gameEnd, issues:[...]}
function strengthSegments(plays,{homeId,awayId}){
 const q={[homeId]:[],[awayId]:[]},segs=[],issues=[];let last=null,end=null;
 const serving=t=>q[t].filter(e=>!(e.second&&q[t].some(o=>o.pair===e.pair&&!o.second))).slice(0,2),count=t=>serving(t).length;
 const advance=to=>{if(last===null){last=to;return;}if(to<last){issues.push("clock_regression");return;}
  while(last<to){
   const served=[...serving(homeId),...serving(awayId)];
   const step=Math.min(to-last,served.length?Math.min(...served.map(p=>p.remaining)):Infinity);
   segs.push({start:last,end:last+step,diffHome:count(awayId)-count(homeId)});
   for(const p of served)p.remaining-=step;
   for(const t of [homeId,awayId])q[t]=q[t].filter(p=>p.remaining>0);
   last+=step;}
 };
 for(const p of plays){
  const type=p.typeDescKey,pd=p.periodDescriptor||{},period=pd.number;
  if(pd.periodType==="SO"||period>4)continue;
  const t=elapsed(period,p.timeInPeriod);if(t===null){issues.push("bad_clock");continue;}
  if(type==="period-start"||type==="game-start"){advance(t);continue;}
  if(type==="period-end"||type==="game-end"){advance(t);end=t;continue;}
  advance(t);
  const d=p.details||{};
  if(type==="penalty"){const team=d.eventOwnerTeamId;if(q[team]===undefined){issues.push("unknown_team");continue;}for(const e of penaltyEntries(d))q[team].push({...e});}
  else if(type==="goal"){const s=d.eventOwnerTeamId,o=s===homeId?awayId:s===awayId?homeId:null;if(o===null){issues.push("unknown_team");continue;}
   if(count(o)>count(s)){const i=serving(o).findIndex(x=>x.minor);if(i>=0)q[o].splice(i,1);}}
 }
 return {segments:segs,gameEnd:end,issues};
}
// shifts: [{startElapsed,endElapsed}] for one player; side: +1 home, -1 away. Returns seconds on PP / PK / even.
function specialTeamsSeconds(shifts,segments,side){
 let pp=0,pk=0,ev=0;
 for(const s of shifts)for(const g of segments){const a=Math.max(s.startElapsed,g.start),b=Math.min(s.endElapsed,g.end);if(b<=a)continue;
  const d=g.diffHome*side,len=b-a;if(d>0)pp+=len;else if(d<0)pk+=len;else ev+=len;}
 return {pp,pk,ev};
}
// Independent plausibility check against the situationCode attached to each official event: [awayGoalie][awaySkaters][homeSkaters][homeGoalie].
function situationAgreement(plays,segments,{homeId,awayId}){
 let agree=0,total=0;
 for(const p of plays){const code=p.situationCode,pd=p.periodDescriptor||{};if(!/^\d{4}$/.test(code??"")||pd.periodType==="SO")continue;
  if(["penalty","goal","period-start","period-end","game-end","game-start"].includes(p.typeDescKey))continue;
  if(code[0]==="0"||code[3]==="0")continue; // pulled goalie: skater counts are not penalty-driven
  const t=elapsed(pd.number,p.timeInPeriod);if(t===null)continue;const g=segments.find(s=>t>=s.start&&t<s.end);if(!g)continue;
  const home=Number(code[2]),away=Number(code[1]),codeDiff=Math.sign(away-home)*-1; // + means home has more skaters
  total++;if(Math.sign(g.diffHome)===codeDiff)agree++;}
 return {events:total,agree,rate:total?Math.round(agree/total*1e4)/1e4:null};
}
module.exports={strengthSegments,specialTeamsSeconds,situationAgreement,penaltyEntries,elapsed,mmss};
