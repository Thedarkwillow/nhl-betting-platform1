"use strict";
// Independent full-game research only. Existing frozen model/history functions unchanged.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const {history}=require("./morning-paper-research.cjs");
const {withoutRepeats}=require("../src/repeated-observations.cjs"),{nativeSource}=require("../src/nfl-postseason.cjs");
const {archive}=require("./report-native-workload-matchup.cjs");
const dt=Date.parse;
const hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const count=x=>Number.isSafeInteger(x)&&x>=0;
// Current published scoring, not historical operator settlement; rule availability cannot precede verification.
const RULE_AT="2026-12-02T00:42:04Z";
function nbaFantasyTenths(s){const fields=["points","rebounds","assists","blocks","steals","turnovers"];return fields.every(k=>count(s?.[k]))?10*s.points+12*s.rebounds+15*s.assists+30*s.blocks+30*s.steals-10*s.turnovers:null;}
const FANTASY_REV="nba_pp_ud_current_published_formula_v1";
const NBA_EXTRA={fieldGoalsMade:"fieldGoalsMade",fieldGoalsAttempted:"fieldGoalsAttempted",freeThrowsMade:"freeThrowsMade",freeThrowsAttempted:"freeThrowsAttempted",threePointersAttempted:"threePointersAttempted",twoPointersMade:"twoPointersMade",twoPointersAttempted:"twoPointersAttempted"};
const EXTRA={NBA:["fantasyTenths","blocksSteals","points_q1","rebounds_q1","assists_q1",...Object.keys(NBA_EXTRA)],NHL:["saves","faceoffsWon","powerPlayPoints","toiSeconds","regulationToiHundredths"],NFL:["pass_longest","rush_longest","reception_longest","passing_yards_q1","rushing_yards_q1","receiving_yards_q1","defensive_interceptions","solo_tackles","def_tackle_assists","def_tackles_with_assist","sacksHalfUnits"]};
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
function supplemental(root,at,sport=null){
 const out=[];
 const add=(s,g,p,market,value,observed,start,opponent,workload,team)=>{if(!(market==="fantasyTenths"?Number.isSafeInteger(value):count(value))||!Number.isFinite(dt(start))||!(dt(start)<dt(observed)&&dt(observed)<=dt(at)))return;out.push({sport:s,market,playerId:String(p.playerId),eventId:String(g),startAt:new Date(dt(start)).toISOString(),availableAt:new Date(dt(observed)).toISOString(),value,officialFinal:true,season:season(s,start,g),opponent,team,workload});};
 if(!sport||sport==="NBA")for(const d of archive(root,"NBA")){
  if(d.kind!=="nba_official_web_final_history_v1"||d.source!=="nba.com official game box score"||d.officialFinalClockVerified!==true||!hash(d.sourceResponseSha256)||!String(d.gameId).padStart(10,"0").startsWith("002"))continue;
  for(const p of d.rows??[])if(p.gameId===d.gameId&&p.appeared===true&&p.identityVerified===true&&p.officialGameFinalVerified===true){
   const v={...extraNBA(p),...(count(p.blocks)&&count(p.steals)?{blocksSteals:p.blocks+p.steals}:{})};
   for(const [m,x] of Object.entries(v))add("NBA",d.gameId,p,m,x,d.capturedAt,d.startAt,p.opponent,{unit:"minutes",value:p.minutes},p.team);
   const f=nbaFantasyTenths(p),known=new Date(Math.max(dt(d.capturedAt),dt(RULE_AT))).toISOString();if(f!==null){const n=out.length;add("NBA",d.gameId,p,"fantasyTenths",f,known,d.startAt,p.opponent,{unit:"minutes",value:p.minutes},p.team);if(out.length>n)out[out.length-1].formulaRevision=FANTASY_REV;}
  }
 }
 if(!sport||sport==="NHL")for(const d of archive(root,"NHL")){
  if(d.kind!=="nhl_official_recent_final_stats_v1"||dt(d.observedAt)>dt(at))continue;
  for(const g of d.games??[]){const e=g.event;if(e?.namespace!=="nhl:official"||e.status!=="post"||e.completed!==true||!/^\d{4}02\d{4}$/.test(String(e.eventId))||!hash(g.sourceDigest)||dt(g.observedAt)>dt(d.observedAt))continue;
   for(const p of g.rows??[]){const m=/^(\d+):([0-5]\d)$/.exec(p.toi??"");if(p.appeared!==true||!m||!e.teams?.some(t=>t.abbr===p.team))continue;for(const k of EXTRA.NHL)if(count(p.stats?.[k]))add("NHL",e.eventId,p,k,p.stats[k],g.observedAt,e.startAt,e.teams.find(t=>t.abbr!==p.team)?.abbr,{unit:"ice_minutes",value:+m[1]+ +m[2]/60},p.team);
    const seconds=60*Number(m[1])+Number(m[2]);if(seconds>0&&seconds<=3900)add("NHL",e.eventId,p,"toiSeconds",seconds,g.observedAt,e.startAt,e.teams.find(t=>t.abbr!==p.team)?.abbr,null,p.team);}
  }
 }
 return out;
}
function nflSpecialist(root,at,{compact=false}={}){if(compact)return withoutRepeats(out=>readSpecialist(root,at,out));const out=[];readSpecialist(root,at,out);return out;}
function readSpecialist(root,at,out){for(const post of [false,true])readSpecialistPart(root,at,out,post);}
function readSpecialistPart(root,at,out,post){const native=nativeSource(post),dir=path.join(root,"research/independent-nfl-specialist-v1",post?"postseason":"");if(!fs.existsSync(dir))return;const digest=b=>createHash("sha256").update(b).digest("hex");for(const f of fs.readdirSync(dir)){if(!/^[a-f0-9]{64}\.json$/.test(f))continue;const raw=fs.readFileSync(path.join(dir,f));if(digest(raw)!==f.slice(0,64))throw Error("specialist_digest");const d=JSON.parse(raw);if(!["independent_nfl_longest_history_v1","independent_nfl_longest_period_history_v2","independent_nfl_specialist_history_v3"].includes(d.kind)||d.sourceUrl!=="https://github.com/nflverse/nflverse-data"||d.licenseUrl!=="https://creativecommons.org/licenses/by/4.0/"||!hash(d.weeklyDigest)||(d.postseason===true)!==post||!Number.isFinite(dt(d.observedAt))||dt(d.observedAt)>dt(at))continue;const wb=fs.readFileSync(path.join(root,native.dir,d.weeklyDigest+".json"));if(digest(wb)!==d.weeklyDigest)throw Error("weekly_digest");const w=JSON.parse(wb);if(!native.accepts(w,d.season)||dt(w.observedAt)>dt(d.observedAt))continue;const games=new Map(w.games.filter(g=>g.completedScoreObserved===true).map(g=>[g.gameId,g])),players=new Map(w.playerRows.map(p=>[JSON.stringify([p.gameId,p.playerId]),p]));for(const r of d.rows??[]){const g=games.get(r.gameId),p=players.get(JSON.stringify([r.gameId,r.playerId]));if(r.defenseReconciled===true){const fields={solo_tackles:"def_tackles_solo",defensive_interceptions:"def_interceptions",def_tackle_assists:"def_tackle_assists",def_tackles_with_assist:"def_tackles_with_assist",sacksHalfUnits:"def_sacks"};if(d.kind==="independent_nfl_specialist_history_v3"&&fields[r.market]===r.weeklyStat&&r.participationBasis==="positive_reconciled_defensive_action"&&g&&p&&p.team===r.team&&p.opponent===r.opponent&&g.startAt===r.startAt&&p.gameStartAt===g.startAt&&dt(g.startAt)<dt(d.observedAt)&&count(r.value))out.push({sport:"NFL",market:r.market,playerId:r.playerId,eventId:r.gameId,startAt:r.startAt,availableAt:d.observedAt,value:r.value,officialFinal:true,season:d.season,opponent:r.opponent,team:r.team,workload:null,participationBasis:r.participationBasis});continue;}const unit={pass_longest:"completions",rush_longest:"carries",reception_longest:"receptions",passing_yards_q1:"completions",rushing_yards_q1:"carries",receiving_yards_q1:"receptions"}[r.market],q1=r.market.endsWith("_q1");if(!unit||!g||!p||p.team!==r.team||p.opponent!==r.opponent||p.gameStartAt!==g.startAt||g.startAt!==r.startAt||!(dt(g.startAt)<dt(d.observedAt))||!Number.isSafeInteger(r.value)||!Number.isSafeInteger(r.opportunities)||r.opportunities<1||r.opportunityUnit!==unit||(!q1?p.stats?.[unit]!==r.opportunities:r.period!=="q1"||p.stats?.[unit]!==r.fullGameOpportunities||p.stats?.[r.market.replace(/_q1$/,"")]!==r.fullGameYards||r.opportunities>r.fullGameOpportunities))continue;out.push({sport:"NFL",market:r.market,playerId:r.playerId,eventId:r.gameId,startAt:r.startAt,availableAt:d.observedAt,value:r.value,officialFinal:true,season:d.season,opponent:r.opponent,team:r.team,workload:{unit,value:r.opportunities}});}out.endDocument?.(d);}}
function nbaQuarter(root,at){
 const dir=path.join(root,"research/independent-traditional-history/nba-periods"),out=[];
 if(!fs.existsSync(dir))return out;const digest=b=>createHash("sha256").update(b).digest("hex");
 for(const f of fs.readdirSync(dir)){if(!/^[a-f0-9]{64}\.json$/.test(f))continue;const raw=fs.readFileSync(path.join(dir,f));if(digest(raw)!==f.slice(0,64))throw Error("quarter_digest");
  const d=JSON.parse(raw);if(d.kind!=="independent_nba_quarter_facts_v1"||d.source!=="NBA official scorer game book"||d.period!=="q1"||!hash(d.nativeDigest)||!hash(d.sourceDigest)||!(dt(d.startAt)<dt(d.observedAt)&&dt(d.observedAt)<=dt(at)))continue;
  const b=fs.readFileSync(path.join(root,"research/pickfinder-public-validation-v1/nba-final-history",d.nativeDigest+".json"));if(digest(b)!==d.nativeDigest)throw Error("quarter_native_digest");
  const n=JSON.parse(b);if(n.kind!=="nba_official_web_final_history_v1"||n.source!=="nba.com official game box score"||!n.officialFinalClockVerified||String(n.gameId)!==d.eventId||n.startAt!==d.startAt||!(dt(n.capturedAt)<=dt(d.observedAt)))continue;
  const h=n.rows.find(p=>p.home===true),a=n.rows.find(p=>p.home===false);if(!h||!a||require("./nba-official-gamebook-periods.cjs").sourceUrl(h.gameDate,a.team,h.team)!==d.sourceUrl)continue;
  const ids=new Set();for(const r of d.rows??[]){if(ids.has(r.playerId))throw Error("duplicate_quarter_player");ids.add(r.playerId);const p=n.rows.filter(x=>String(x.playerId)===r.playerId&&x.team===r.team&&x.opponent===r.opponent&&x.appeared===true&&x.identityVerified===true&&x.officialGameFinalVerified===true);if(p.length!==1||!Number.isInteger(r.seconds)||r.seconds<=0||r.seconds>720||r.seconds>p[0].minutes*60+2)continue;
   for(const m of ["points_q1","rebounds_q1","assists_q1"]){const v=r.stats?.[m];if(!count(v)||v>p[0][m.replace(/_q1$/,"")])continue;out.push({sport:"NBA",market:m,playerId:r.playerId,eventId:d.eventId,startAt:d.startAt,availableAt:d.observedAt,value:v,officialFinal:true,season:season("NBA",d.startAt,d.eventId),team:r.team,opponent:r.opponent,workload:{unit:"quarter_minutes",value:r.seconds/60}});}
  }
 }return out;
}
function load(root,at,sport=null,{oneCutoff=false}={}){
 // oneCutoff: for a process that reads one cutoff once and takes the earliest evidence of each fact. It releases unselected
 // NFL files and unchanged repeats of archived NFL rows instead of holding them all.
 if(sport!==null&&!["NBA","NHL","NFL"].includes(sport))throw Error("history_sport");
 const rows=[...history(root,at,{context:true,sport,retainFiles:!oneCutoff}),...supplemental(root,at,sport)];
 // A direct box value and a reconciled landing credit can describe the same appearance.
 // Keep the first evidence time and retain conflicting values for downstream quarantine.
 const pp=new Map();let next=0;
 for(const x of rows){
  if(x.sport==="NHL"&&x.market==="powerPlayPoints"){
   const k=JSON.stringify([x.eventId,x.startAt,x.playerId,x.team,x.opponent,x.value]);
   if(pp.has(k)){
    const i=pp.get(k);
    if(dt(x.availableAt)<dt(rows[i].availableAt))rows[i]=x;
    continue;
   }
   pp.set(k,next);
  }
  rows[next++]=x;
 }
 rows.length=next;
 return [...rows,
  ...(!sport||sport==="NFL"?nflSpecialist(root,at,{compact:oneCutoff}):[]),...(!sport||sport==="NBA"?nbaQuarter(root,at):[]),
  ...(!sport||sport==="NHL"?require("./independent-nhl-regulation-toi.cjs").load(root,at):[]),
  ...(!sport||sport==="NFL"?require("./independent-nfl-fantasy-history.cjs").load(root,at,{compact:oneCutoff}):[])].map(r=>({...r,season:r.season??season(r.sport,r.startAt,r.eventId)}));
}
module.exports={load,season,extraNBA,EXTRA,nflSpecialist,nbaQuarter,nbaFantasyTenths,RULE_AT,FANTASY_REV};
