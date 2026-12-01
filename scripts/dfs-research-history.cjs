"use strict";
// Independent full-game research only. Existing frozen model/history functions unchanged.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const {history}=require("./morning-paper-research.cjs");
const {archive}=require("./report-native-workload-matchup.cjs");
const dt=Date.parse;
const hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const count=x=>Number.isSafeInteger(x)&&x>=0;
const NBA_EXTRA={fieldGoalsMade:"fieldGoalsMade",fieldGoalsAttempted:"fieldGoalsAttempted",freeThrowsMade:"freeThrowsMade",freeThrowsAttempted:"freeThrowsAttempted",threePointersAttempted:"threePointersAttempted",twoPointersMade:"twoPointersMade",twoPointersAttempted:"twoPointersAttempted"};
const EXTRA={NBA:["blocksSteals",...Object.keys(NBA_EXTRA)],NHL:["saves","faceoffsWon","powerPlayPoints"],NFL:["pass_longest","rush_longest","reception_longest"]};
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
function nflSpecialist(root,at){const dir=path.join(root,"research/independent-nfl-specialist-v1"),out=[];if(!fs.existsSync(dir))return out;const digest=b=>createHash("sha256").update(b).digest("hex");for(const f of fs.readdirSync(dir)){if(!/^[a-f0-9]{64}\.json$/.test(f))continue;const raw=fs.readFileSync(path.join(dir,f));if(digest(raw)!==f.slice(0,64))throw Error("specialist_digest");const d=JSON.parse(raw);if(d.kind!=="independent_nfl_longest_history_v1"||d.sourceUrl!=="https://github.com/nflverse/nflverse-data"||d.licenseUrl!=="https://creativecommons.org/licenses/by/4.0/"||!hash(d.weeklyDigest)||!Number.isFinite(dt(d.observedAt))||dt(d.observedAt)>dt(at))continue;const wb=fs.readFileSync(path.join(root,"research/pickfinder-public-nfl-v1/season",d.weeklyDigest+".json"));if(digest(wb)!==d.weeklyDigest)throw Error("weekly_digest");const w=JSON.parse(wb);if(w.kind!=="nflverse_public_native_history_v1"||w.season!==d.season||dt(w.observedAt)>dt(d.observedAt))continue;const games=new Map(w.games.filter(g=>g.completedScoreObserved===true).map(g=>[g.gameId,g])),players=new Map(w.playerRows.map(p=>[JSON.stringify([p.gameId,p.playerId]),p]));for(const r of d.rows??[]){const g=games.get(r.gameId),p=players.get(JSON.stringify([r.gameId,r.playerId])),unit={pass_longest:"completions",rush_longest:"carries",reception_longest:"receptions"}[r.market];if(!unit||!g||!p||p.team!==r.team||p.opponent!==r.opponent||p.gameStartAt!==g.startAt||g.startAt!==r.startAt||!(dt(g.startAt)<dt(d.observedAt))||!Number.isSafeInteger(r.value)||!Number.isSafeInteger(r.opportunities)||r.opportunities<1||r.opportunityUnit!==unit||p.stats?.[unit]!==r.opportunities)continue;out.push({sport:"NFL",market:r.market,playerId:r.playerId,eventId:r.gameId,startAt:r.startAt,availableAt:d.observedAt,value:r.value,officialFinal:true,season:d.season,opponent:r.opponent,team:r.team,workload:{unit,value:r.opportunities}});}}return out;}
function load(root,at){return [...history(root,at,{context:true}),...supplemental(root,at),...nflSpecialist(root,at)].map(r=>({...r,season:r.season??season(r.sport,r.startAt,r.eventId)}));}
module.exports={load,season,extraNBA,EXTRA,nflSpecialist};
