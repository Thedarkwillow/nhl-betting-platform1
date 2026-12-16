"use strict";
// Bounded read-only adapter over the existing archive research/pickfinder-public-validation-v1/nba-final-history/<sha256>.json
// (official nba.com final box scores, kind nba_official_web_final_history_v1; claude-models paths, read only). No provider
// calls and no archive writes. Every file must match its content digest. Only observations made at least 72 hours after the
// start count; if several settled observations of a game disagree the game is quarantined, otherwise the earliest is used, so
// replays stay stable as the archive grows. Regular-season games only, sorted by game ID, at most 100 per batch from an
// offset. Player names, derived combos and platform fantasy scores are never read into the batch.
const {createHash}=require("node:crypto");
const {readdirSync,readFileSync,writeFileSync}=require("node:fs");
const path=require("node:path");
const DIR="research/pickfinder-public-validation-v1/nba-final-history";
const KIND="nba_official_web_final_history_v1";
const SOURCE="nba.com official game box score";
const SETTLE_MS=72*3600e3;
const BASIC=["points","rebounds","assists","threePointersMade","steals","blocks","turnovers"];
const DETAIL=["fieldGoalsMade","fieldGoalsAttempted","twoPointersMade","twoPointersAttempted","threePointersAttempted","freeThrowsMade","freeThrowsAttempted"];
const sha=b=>createHash("sha256").update(b).digest("hex");
const clock=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/.test(x)&&Number.isFinite(Date.parse(x));
const code=x=>typeof x==="string"&&/^[A-Z]{3}$/.test(x);
const count=x=>Number.isSafeInteger(x)&&x>=0&&x<=32767;
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
function requireThat(ok,c){if(!ok)throw Error(c);}
const gameKey=id=>{requireThat(Number.isSafeInteger(id)&&id>0&&id<1e8,"game_scope");return String(id).padStart(10,"0");};
function snapshot(name,bytes,now=Date.now()){
 requireThat(/^[a-f0-9]{64}\.json$/.test(name)&&sha(bytes)===name.slice(0,64),"archive_digest");
 const d=JSON.parse(bytes.toString("utf8"));
 requireThat(d.kind===KIND&&d.source===SOURCE&&Array.isArray(d.rows),"source_identity");
 requireThat(clock(d.capturedAt)&&Date.parse(d.capturedAt)<=now&&clock(d.startAt),"source_clock");
 return {name,sha256:name.slice(0,64),doc:d,gameId:gameKey(d.gameId)};
}
function seconds(m){
 requireThat(typeof m==="number"&&Number.isFinite(m)&&m>=0&&m<=80,"invalid_minutes");
 const s=Math.round(m*60);requireThat(Math.abs(m*60-s)<0.01,"invalid_minutes");return s;
}
const canonical=rows=>JSON.stringify(rows.map(r=>[r.playerId,r.team,r.opponent,r.home,r.wl,r.minutes,...BASIC.map(k=>r[k]),
 ...DETAIL.map(k=>r[k]??null)]).sort((a,b)=>a[0]-b[0]));
function gameRecord(snap){
 const d=snap.doc,id=snap.gameId;
 requireThat(d.officialFinalClockVerified===true&&d.historicalAppearancesOnly===true,"game_not_final");
 requireThat(hex(d.sourceResponseSha256),"source_digest");
 const ev=d.scheduleEvidence;requireThat(ev&&hex(ev.routeResponseSha256)&&hex(ev.independentResponseSha256),"schedule_evidence");
 const startAt=new Date(Date.parse(d.startAt)).toISOString(),observedAt=new Date(Date.parse(d.capturedAt)).toISOString();
 const seen=new Set(),per={},players=[];
 for(const r of d.rows){
  requireThat(Number.isSafeInteger(r.playerId)&&r.playerId>0&&!seen.has(r.playerId),"invalid_player");
  requireThat(r.gameId===d.gameId,"row_game_mismatch");
  requireThat(r.appeared===true&&r.identityVerified===true&&r.officialGameFinalVerified===true,"not_verified");
  requireThat(code(r.team)&&code(r.opponent)&&r.team!==r.opponent&&typeof r.home==="boolean"&&(r.wl==="W"||r.wl==="L"),"invalid_teams");
  requireThat(BASIC.every(k=>count(r[k])),"invalid_stat");
  const has=DETAIL.map(k=>r[k]!==undefined&&r[k]!==null);
  requireThat(has.every(Boolean)||!has.some(Boolean),"invalid_stat");
  const detail=has[0];
  if(detail){
   requireThat(DETAIL.every(k=>count(r[k])),"invalid_stat");
   requireThat(r.fieldGoalsMade===r.twoPointersMade+r.threePointersMade&&r.fieldGoalsAttempted===r.twoPointersAttempted+r.threePointersAttempted
    &&r.points===2*r.twoPointersMade+3*r.threePointersMade+r.freeThrowsMade&&r.fieldGoalsMade<=r.fieldGoalsAttempted
    &&r.twoPointersMade<=r.twoPointersAttempted&&r.threePointersMade<=r.threePointersAttempted&&r.freeThrowsMade<=r.freeThrowsAttempted,"invalid_stat");
  }
  const t=per[r.team]??={team:r.team,opponent:r.opponent,isHome:r.home,won:r.wl==="W",points:0,playerRows:0};
  requireThat(t.opponent===r.opponent&&t.isHome===r.home&&t.won===(r.wl==="W"),"invalid_teams");
  t.points+=r.points;t.playerRows++;seen.add(r.playerId);
  players.push({playerId:r.playerId,team:r.team,opponent:r.opponent,secondsPlayed:seconds(r.minutes),points:r.points,
   rebounds:r.rebounds,assists:r.assists,threesMade:r.threePointersMade,steals:r.steals,blocks:r.blocks,turnovers:r.turnovers,
   fgm:detail?r.fieldGoalsMade:null,fga:detail?r.fieldGoalsAttempted:null,twoPm:detail?r.twoPointersMade:null,
   twoPa:detail?r.twoPointersAttempted:null,threePa:detail?r.threePointersAttempted:null,ftm:detail?r.freeThrowsMade:null,
   fta:detail?r.freeThrowsAttempted:null});
 }
 const teams=Object.values(per);
 requireThat(teams.length===2&&teams[0].opponent===teams[1].team&&teams[1].opponent===teams[0].team
  &&teams[0].isHome!==teams[1].isHome&&teams[0].won!==teams[1].won,"invalid_teams");
 teams.sort((a,b)=>a.isHome-b.isHome);
 const [away,home]=teams;
 requireThat(away.points!==home.points&&(away.won===(away.points>home.points)),"team_score_mismatch");
 return {game_id:id,season:2000+ +id.slice(3,5),away_team:away.team,home_team:home.team,start_at:startAt,source:SOURCE,
  source_response_sha256:d.sourceResponseSha256,schedule_route_sha256:ev.routeResponseSha256,
  schedule_independent_sha256:ev.independentResponseSha256,observed_at:observedAt,archive_key:DIR+"/"+snap.name,
  archive_sha256:snap.sha256,player_rows:players.length,
  teams:teams.map(t=>({team:t.team,isHome:t.isHome,won:t.won,points:t.points,playerRows:t.playerRows})),players};
}
function observations(files,now=Date.now()){
 const byGame=new Map();
 for(const {name,bytes} of files){
  const snap=snapshot(name,bytes,now);
  if(!byGame.has(snap.gameId))byGame.set(snap.gameId,[]);byGame.get(snap.gameId).push(snap);
 }
 return byGame;
}
function buildBatch(byGame,{offset=0,limit=100,season=null}={}){
 requireThat(Number.isSafeInteger(offset)&&offset>=0&&offset<=10000&&Number.isSafeInteger(limit)&&limit>=1&&limit<=100,"invalid_batch");
 requireThat(season===null||(Number.isSafeInteger(season)&&season>=2000&&season<=2100),"invalid_batch");
 const result={kind:"restricted_neon_nba_web_final_batch_v1",season,offset,nextOffset:offset,gamesInArchive:0,observations:0,
  nonRegularSeason:0,unsettled:0,settledGames:0,scanned:0,eligible:0,playerRows:0,rejected:{},paidRequests:0,records:[]};
 const settled=[];
 for(const [id,obs] of byGame){
  if(season!==null&&2000+ +id.slice(3,5)!==season)continue;
  result.gamesInArchive++;result.observations+=obs.length;
  if(!/^002\d{7}$/.test(id)){result.nonRegularSeason++;continue;}
  const ok=obs.filter(o=>Date.parse(o.doc.startAt)+SETTLE_MS<=Date.parse(o.doc.capturedAt));
  if(!ok.length){result.unsettled++;continue;}
  ok.sort((a,b)=>Date.parse(a.doc.capturedAt)-Date.parse(b.doc.capturedAt)||(a.name<b.name?-1:1));
  settled.push({id,ok});
 }
 settled.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);result.settledGames=settled.length;
 for(const {ok} of settled.slice(offset,offset+limit)){
  result.scanned++;result.nextOffset++;
  try{
   requireThat(new Set(ok.map(o=>canonical(o.doc.rows))).size===1,"conflicting_observations");
   result.records.push(gameRecord(ok[0]));
  }catch(e){const c=/^[a-z_]+$/.test(e.message)?e.message:"invalid_archive";result.rejected[c]=(result.rejected[c]??0)+1;}
 }
 result.eligible=result.records.length;
 result.playerRows=result.records.reduce((n,x)=>n+x.players.length,0);
 return result;
}
function readDir(dir=DIR){
 return readdirSync(dir).filter(n=>n.endsWith(".json")).sort().map(name=>({name,bytes:readFileSync(path.join(dir,name))}));
}
if(require.main===module){
 try{
  const args=process.argv.slice(2),season=args[0]==="all"?null:Number(args[0]),offset=Number(args[1]||0),limit=Number(args[2]||100),output=args[3];
  const t=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date()).map(x=>[x.type,x.value])),minute=+t.hour*60+ +t.minute;
  if(minute>=350&&minute<=460||minute>=530&&minute<=640)throw Error("protected_window");
  const r=buildBatch(observations(readDir()),{offset,limit,season});
  const {records,...summary}=r;
  if(output)writeFileSync(output,JSON.stringify(r),{mode:0o600,flag:"wx"});
  console.log(JSON.stringify(summary));
  if(Object.keys(r.rejected).length)process.exitCode=1;
 }catch(e){console.error(JSON.stringify({status:"archive_intake_failed",code:/^[a-z_]+$/.test(e.message)?e.message:"invalid_archive",paidRequests:0}));process.exitCode=1;}
}
module.exports={snapshot,observations,gameRecord,buildBatch,seconds,SETTLE_MS,DIR};
