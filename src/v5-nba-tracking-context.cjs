"use strict";
// Documented PropLine final NBA tracking fields, only after exact native
// player/team/game, official box totals, and the existing shot reconciliation.
const dt=Date.parse,finite=Number.isFinite,hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const FRAME="propline_nba_tracking_zones_v1",FIELDS=["touches","potential_assists","reb_chances","time_of_possession","usage_pct","pace","possessions"];
const counts=new Set(["touches","potential_assists","reb_chances"]);
const id=x=>/^\d+$/.test(String(x??""))?String(x).replace(/^0+(?=\d)/,""):null;
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
function good(k,v,minutes){return FIELDS.includes(k)&&finite(v)&&v>=0&&(!counts.has(k)||Number.isSafeInteger(v))&&
 (k!=="time_of_possession"||v<=minutes+.12)&&(k!=="usage_pct"||v<=100)&&(k!=="pace"||v<=200)&&(k!=="possessions"||v<=250);}
function extract(stats,rows){
 const by=new Map(),conflicts=new Set();
 for(const x of stats){if(!FIELDS.includes(x.stat_type)||!/^nba:\d+$/.test(x.player_id??""))continue;
  const playerId=x.player_id.slice(4),m=rows.get(playerId);if(!m)continue;
  const k=JSON.stringify([playerId,x.stat_type]),minutes=m.r.minutes;
  if(x.team_abbr!==m.tm||!good(x.stat_type,x.stat_value,minutes)||by.has(k)){conflicts.add(k);continue;}
  by.set(k,x.stat_value);
 }
 const out=[];
 for(const [playerId,m] of rows){const metrics={};
  for(const f of FIELDS){const k=JSON.stringify([playerId,f]);if(by.has(k)&&!conflicts.has(k))metrics[f]=by.get(k);}
  if(Object.keys(metrics).length)out.push({playerId,team:m.tm,minutes:m.r.minutes,metrics});
 }
 return out;
}
// Derive exact regulation Q4 opportunity from provider-verified on-court
// lineups after each action. Require complete game time and independently
// reconciled official player minutes; no interval estimation when missing.
function lateMinutes(play,rows,score){
 if(play.on_court_verified!==true||!Array.isArray(play.plays)||!play.plays.length)return null;
 const ids=(v,side)=>Array.isArray(v)&&v.length===5&&new Set(v).size===5&&v.every(x=>/^nba:\d+$/.test(x)&&rows.get(x.slice(4))?.side===side)?v.map(x=>x.slice(4)):null;
 const lineup=x=>{const home=ids(x?.home,"home"),away=ids(x?.away,"away");return home&&away?[...home,...away]:null;};
 let previous=lineup(play.starters),time=0,home=0,away=0,lastPeriod=0;const totals=new Map([...rows.keys()].map(id=>[id,{all:0,q4:0,blowout:0}]));
 if(!previous)return null;
 for(const x of play.plays){
  const t=x.elapsed_seconds,p=x.period,next=lineup(x.on_court);
  if(!next||!finite(t)||t<time||!Number.isSafeInteger(p)||p<1||p>12||p<lastPeriod||!Number.isSafeInteger(x.score_home)||!Number.isSafeInteger(x.score_away)||x.score_home<0||x.score_away<0)return null;
  const start=p<=4?(p-1)*720:2880+(p-5)*300,end=p<=4?p*720:2880+(p-4)*300;
  if(t<start-1||t>end+1||(p!==lastPeriod&&lastPeriod!==0&&Math.abs(time-start)>1))return null;
  const duration=t-time,q4=Math.max(0,Math.min(t,2880)-Math.max(time,2160));
  for(const id of previous){const v=totals.get(id);v.all+=duration;v.q4+=q4;if(Math.abs(home-away)>=20)v.blowout+=q4;}
  previous=next;time=t;home=x.score_home;away=x.score_away;lastPeriod=p;
 }
 if(lastPeriod<4||Math.abs(time-(2880+Math.max(0,lastPeriod-4)*300))>1||home!==score?.home_score||away!==score?.away_score)return null;
 if([...totals].some(([id,v])=>Math.abs(v.all/60-rows.get(id).r.minutes)>.12))return null;
 return totals;
}
function explicitRoster(players,rows){
 const out=[],seen=new Set();
 for(const p of players??[]){
  if(!/^nba:\d+$/.test(p.player_id??"")||String(p.nba_person_id)!==p.player_id.slice(4)||!["home","away"].includes(p.team)||typeof p.played!=="boolean")return null;
  const id=p.player_id.slice(4),team=[...rows.values()].find(x=>x.side===p.team)?.tm;
  if(!team||team!==p.team_tricode||seen.has(id)||p.played!==rows.has(id)||(p.played&&rows.get(id).tm!==team))return null;
  seen.add(id);out.push({playerId:id,team,played:p.played});
 }
 return out.length>=rows.size?out:null;
}
function validate(game){
 const t=game.tracking;if(t===undefined)return true;
 if(game.coordinateFrame!==FRAME||!hash(t.statsDigest)||!Array.isArray(t.rows)||!t.rows.length||t.rows.length>game.rows.length)return false;
 const seen=new Set();
 if(t.roster!==undefined&&(!hash(t.playsDigest)||!Array.isArray(t.roster)||new Set(t.roster.map(r=>r.playerId)).size!==t.roster.length||!t.roster.every(r=>/^\d+$/.test(r.playerId)&&[game.home,game.away].includes(r.team)&&typeof r.played==="boolean"&&r.played===game.rows.some(x=>x.playerId===r.playerId&&x.team===r.team))))return false;
 return t.rows.every(r=>{
  const b=game.rows.find(x=>String(x.playerId)===String(r.playerId)&&x.team===r.team);
  if(!b||seen.has(r.playerId)||!finite(r.minutes)||r.minutes<=0||r.minutes>70||!r.metrics||!Object.entries(r.metrics).every(([k,v])=>good(k,v,r.minutes))||(!Object.keys(r.metrics).length&&r.q4Minutes===undefined)|| (r.q4Minutes!==undefined&&(!hash(t.playsDigest)||!finite(r.q4Minutes)||r.q4Minutes<0||r.q4Minutes>12.01||r.q4Minutes>r.minutes+.12||!finite(r.blowoutQ4Minutes)||r.blowoutQ4Minutes<0||r.blowoutQ4Minutes>r.q4Minutes)))return false;
  seen.add(r.playerId);return true;
 });
}
function lookup(packets){
 const players=new Map(),seen=new Map(),conflicts=new Set();
 for(const p of packets){if(!hash(p.sha256)||!(dt(p.observedAt)<=dt(p.readbackAt)))continue;
  for(const game of p.games??[]){if(!game.tracking||!validate(game)||!(dt(game.startAt)<dt(p.observedAt)))continue;
   for(const r of game.tracking.rows){const e=id(game.eventId),k=JSON.stringify([e,r.playerId]),old=seen.get(k),v={...r,roster:game.tracking.roster,eventId:e,startAt:game.startAt,availableAt:p.readbackAt};
    if(!e)continue;if(old&&JSON.stringify([old.team,old.startAt,old.minutes,old.metrics,old.roster,old.q4Minutes,old.blowoutQ4Minutes])!==JSON.stringify([v.team,v.startAt,v.minutes,v.metrics,v.roster,v.q4Minutes,v.blowoutQ4Minutes])){conflicts.add(k);continue;}
    if(!old||dt(v.availableAt)<dt(old.availableAt))seen.set(k,v);
   }
  }
 }
 for(const [k,r] of seen)if(!conflicts.has(k))(players.get(r.playerId)??players.set(r.playerId,[]).get(r.playerId)).push(r);
 for(const a of players.values())a.sort((a,b)=>dt(b.startAt)-dt(a.startAt));
 const byMarket={
  points:["touches","time_of_possession","usage_pct","possessions","pace"],threePointersMade:["touches","usage_pct","possessions","pace"],
  assists:["potential_assists","time_of_possession","touches","possessions","pace"],rebounds:["reb_chances","possessions","pace"]
 };
 const names={touches:"Touches",time_of_possession:"TimeOfPossession",usage_pct:"Usage",possessions:"Possessions",pace:"Pace",potential_assists:"PotentialAssists",reb_chances:"ReboundChances"};
 return (g,rs,availability)=>{
  if(g.sport!=="NBA"||!byMarket[g.market]||!(dt(g.asOf)<dt(g.startAt)))return {};
  const team=require("./team-identity-registry.cjs").canonicalTeam("NBA",g.team);if(!team)return {};
  const source=new Map((players.get(String(g.playerId))??[]).filter(x=>x.team===team&&x.eventId!==id(g.eventId)&&dt(x.availableAt)<=dt(g.asOf)&&dt(x.startAt)<dt(g.asOf)).map(x=>[x.eventId,x]));
  const paired=rs.filter(r=>r.officialFinal===true&&r.disposition!=="verified_void"&&dt(r.startAt)<dt(r.availableAt)&&dt(r.availableAt)<=dt(g.asOf)&&dt(r.startAt)<dt(g.asOf)&&source.get(id(r.eventId))&&dt(source.get(id(r.eventId)).startAt)===dt(r.startAt)&&require("./team-identity-registry.cjs").canonicalTeam("NBA",r.team)===team).map(r=>({...r,tracking:source.get(id(r.eventId))})).sort((a,b)=>dt(b.startAt)-dt(a.startAt));
  const out={},distribution=require("./v5-opportunity-research.cjs").distribution;
  for(const f of byMarket[g.market]){
   const rows=paired.filter(r=>finite(r.tracking.metrics[f])&&r.tracking.metrics[f]>=0&&
    (!(f==="potential_assists"||f==="reb_chances")||r.tracking.metrics[f]>=r.value)).slice(0,20);
   if(rows.length<8)continue;
   // Use recorded tracking counts only; no estimates of unobserved touches,
   // rebound chances or assists. Trend is a candidate, not a forecast claim.
   const vals=rows.map(r=>r.tracking.metrics[f]);
   if(f==="usage_pct"&&vals.some(x=>x>1)&&vals.some(x=>x>0&&x<=1))continue;
   const base=mean(vals),recent=mean(vals.slice(0,5));if(!(base>0))continue;
   const ratio=Math.max(.75,Math.min(1.25,1+.5*(recent/base-1))),p=distribution(rows,g.line,r=>r.value*ratio,{minimum:8,decay:8});
   if(p)out["nbaTracking"+names[f]]=p.higher;
  }
  const q4=paired.filter(r=>finite(r.tracking.q4Minutes)).slice(0,20);
  if(q4.length>=8){const values=q4.map(r=>r.tracking.q4Minutes),base=mean(values);if(base>0){
   const p=distribution(q4,g.line,r=>r.value*Math.max(.75,Math.min(1.25,1+.25*(mean(values.slice(0,5))/base-1))),{minimum:8,decay:8});
   if(p)out.nbaTrackingFourthQuarterMinutes=p.higher;
  }}
  // Game usage with/without exactly identified current out teammates, only
  // when the archived current availability was retained before this offer.
  const mates=availability?.availabilityIds?.teammatesOut;
  if(["points","threePointersMade"].includes(g.market)&&dt(availability?.at)<=dt(g.asOf)&&Array.isArray(mates)&&mates.length&&mates.every(m=>/^\d+$/.test(String(m)))){
   const match=(r,want)=>mates.every(m=>r.tracking.roster?.some(x=>x.team===team&&x.playerId===String(m)&&x.played===want));
   const withAll=paired.filter(r=>finite(r.tracking.metrics.usage_pct)&&match(r,true)),withoutAll=paired.filter(r=>finite(r.tracking.metrics.usage_pct)&&match(r,false));
   if(withAll.length>=5&&withoutAll.length>=5){
    const withRate=mean(withAll.map(r=>r.tracking.metrics.usage_pct)),withoutRate=mean(withoutAll.map(r=>r.tracking.metrics.usage_pct));
    if(withRate>0&&withoutRate>0&&((withRate>1)===(withoutRate>1))){
     const factor=1+(withoutRate/withRate-1)*withoutAll.length/(8+withoutAll.length),p=distribution(paired.slice(0,20),g.line,r=>r.value*Math.max(.75,Math.min(1.25,factor)),{minimum:8,decay:8});
     if(p)out.nbaTrackingUsageWithWithoutTeammates=p.higher;
    }
   }
  }
  return out;
 };
}
module.exports={FRAME,FIELDS,extract,lateMinutes,explicitRoster,validate,lookup};
