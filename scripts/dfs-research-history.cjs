"use strict";
// Independent full-game research only. Existing frozen model/history functions unchanged.
const {history}=require("./morning-paper-research.cjs");
const {archive}=require("./report-native-workload-matchup.cjs");
const dt=Date.parse;
const hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const count=x=>Number.isSafeInteger(x)&&x>=0;
const NBA_EXTRA={fieldGoalsMade:"fieldGoalsMade",fieldGoalsAttempted:"fieldGoalsAttempted",freeThrowsMade:"freeThrowsMade",freeThrowsAttempted:"freeThrowsAttempted",threePointersAttempted:"threePointersAttempted",twoPointersMade:"twoPointersMade",twoPointersAttempted:"twoPointersAttempted"};
const EXTRA={NBA:["blocksSteals",...Object.keys(NBA_EXTRA)],NHL:["saves","faceoffsWon","powerPlayPoints"]};
function season(s,start,eventId){if(s==="NFL"){const m=/^(\d{4})_/.exec(String(eventId));return m?Number(m[1]):null;}const m=(s==="NBA"?/^002(\d{2})\d{5}$/:/^(\d{4})02\d{4}$/).exec(s==="NBA"?String(eventId).padStart(10,"0"):String(eventId));if(!m)return null;return s==="NBA"?2000+Number(m[1]):Number(m[1]);}
function extraNBA(stats){
 const out={};
 for(const [k,v] of Object.entries(NBA_EXTRA))if(count(stats?.[v]))out[k]=stats[v];
 for(const [name,total,part] of [["twoPointersMade","fieldGoalsMade","threePointersMade"],["twoPointersAttempted","fieldGoalsAttempted","threePointersAttempted"]])if(count(stats?.[total])&&count(stats?.[part])&&stats[total]>=stats[part])out[name]=stats[total]-stats[part];
 for(const [made,attempt] of [["fieldGoalsMade","fieldGoalsAttempted"],["freeThrowsMade","freeThrowsAttempted"],["twoPointersMade","twoPointersAttempted"]])if(count(out[made])&&count(out[attempt])&&out[made]>out[attempt]){delete out[made];delete out[attempt];}
 if(count(stats?.threePointersMade)&&count(out.threePointersAttempted)&&stats.threePointersMade>out.threePointersAttempted)delete out.threePointersAttempted;
 // Basic scoring identity detects inconsistent field-goal counts.
 if(count(out.fieldGoalsMade)&&count(out.freeThrowsMade)&&count(stats?.threePointersMade)&&count(stats?.points)&&2*out.fieldGoalsMade+stats.threePointersMade+out.freeThrowsMade!==stats.points)return {};
 return out;
}
function supplemental(root,at){
 const out=[];
 const add=(s,g,p,market,value,observed,start,opponent,workload,team)=>{if(!count(value)||!Number.isFinite(dt(start))||!(dt(start)<dt(observed)&&dt(observed)<=dt(at)))return;out.push({sport:s,market,playerId:String(p.playerId),eventId:String(g),startAt:new Date(dt(start)).toISOString(),availableAt:new Date(dt(observed)).toISOString(),value,officialFinal:true,season:season(s,start,g),opponent,team,workload});};
 for(const d of archive(root,"NBA")){
  if(d.kind!=="nba_official_web_final_history_v1"||d.source!=="nba.com official game box score"||d.officialFinalClockVerified!==true||!hash(d.sourceResponseSha256)||!String(d.gameId).padStart(10,"0").startsWith("002"))continue;
  for(const p of d.rows??[])if(p.gameId===d.gameId&&p.appeared===true&&p.identityVerified===true&&p.officialGameFinalVerified===true){
   const v={...extraNBA(p),...(count(p.blocks)&&count(p.steals)?{blocksSteals:p.blocks+p.steals}:{})};
   for(const [m,x] of Object.entries(v))add("NBA",d.gameId,p,m,x,d.capturedAt,d.startAt,p.opponent,{unit:"minutes",value:p.minutes},p.team);
  }
 }
 for(const d of archive(root,"NHL")){
  if(d.kind!=="nhl_official_recent_final_stats_v1"||dt(d.observedAt)>dt(at))continue;
  for(const g of d.games??[]){const e=g.event;if(e?.namespace!=="nhl:official"||e.status!=="post"||e.completed!==true||!/^\d{4}02\d{4}$/.test(String(e.eventId))||!hash(g.sourceDigest)||dt(g.observedAt)>dt(d.observedAt))continue;
   for(const p of g.rows??[]){const m=/^(\d+):([0-5]\d)$/.exec(p.toi??"");if(p.appeared!==true||!m||!e.teams?.some(t=>t.abbr===p.team))continue;for(const k of EXTRA.NHL)if(count(p.stats?.[k]))add("NHL",e.eventId,p,k,p.stats[k],g.observedAt,e.startAt,e.teams.find(t=>t.abbr!==p.team)?.abbr,{unit:"ice_minutes",value:+m[1]+ +m[2]/60},p.team);}
  }
 }
 return out;
}
function load(root,at){return [...history(root,at,{context:true}),...supplemental(root,at)].map(r=>({...r,season:r.season??season(r.sport,r.startAt,r.eventId)}));}
module.exports={load,season,extraNBA,EXTRA};
