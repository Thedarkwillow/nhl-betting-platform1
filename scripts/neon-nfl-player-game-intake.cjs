"use strict";
// Bounded read-only adapter over the existing attributed NFL archive research/pickfinder-public-nfl-v1/season/<sha256>.json
// (written by public-nfl-native-history.py, claude-models). No provider calls and no archive writes.
// For one season it uses the latest content-addressed snapshot, keeps completed games observed at least 72 hours after
// kickoff, sorts them by game ID and emits at most 100 games starting at an offset.
const {createHash}=require("node:crypto");
const {readdirSync,readFileSync,writeFileSync}=require("node:fs");
const path=require("node:path");
const DIR="research/pickfinder-public-nfl-v1/season";
const KIND="nflverse_public_native_history_v1";
const SOURCE="nflverse-data via nflreadpy";
const SETTLE_MS=72*3600e3;
const STATS=["completions","attempts","passing_yards","passing_tds","passing_interceptions","carries","rushing_yards","rushing_tds",
 "receptions","targets","receiving_yards","receiving_tds","fg_made","fg_att","pat_made","pat_att"];
const NONNEG=new Set(STATS.filter(k=>!/_yards$/.test(k)));
const sha=b=>createHash("sha256").update(b).digest("hex");
const clock=x=>typeof x==="string"&&/Z$/.test(x)&&Number.isFinite(Date.parse(x));
const code=x=>typeof x==="string"&&/^[A-Z]{2,3}$/.test(x);
function requireThat(ok,c){if(!ok)throw Error(c);}
function snapshot(name,bytes,now=Date.now()){
 requireThat(/^[a-f0-9]{64}\.json$/.test(name)&&sha(bytes)===name.slice(0,64),"archive_digest");
 const d=JSON.parse(bytes.toString("utf8"));
 requireThat(d.kind===KIND&&Number.isSafeInteger(d.season)&&Array.isArray(d.games)&&Array.isArray(d.playerRows),"source_identity");
 requireThat(String(d.attribution?.source||"").includes(SOURCE)&&/^CC BY 4\.0/.test(String(d.attribution?.license||"")),"attribution");
 requireThat(clock(d.observedAt)&&Date.parse(d.observedAt)<=now,"source_clock");
 return {name,sha256:name.slice(0,64),doc:d};
}
function gameRecord(s,g,rows){
 const d=s.doc,id=g.gameId;
 requireThat(typeof id==="string"&&new RegExp("^"+d.season+"_(\\d{2})_[A-Z]{2,3}_[A-Z]{2,3}$").test(id)&&g.season===d.season,"game_scope");
 requireThat(Number.isSafeInteger(g.week)&&g.week>=1&&g.week<=23&&+id.slice(5,7)===g.week,"game_week");
 requireThat(code(g.away)&&code(g.home)&&g.away!==g.home,"invalid_teams");
 requireThat(clock(g.startAt)&&g.completedScoreObserved===true,"game_clock");
 requireThat(g.espnEventId===null||(typeof g.espnEventId==="string"&&/^\d{1,12}$/.test(g.espnEventId)),"invalid_espn_id");
 const seen=new Set(),players=[],perTeam={[g.away]:0,[g.home]:0};
 for(const r of rows){
  requireThat(typeof r.playerId==="string"&&/^\d{2}-\d{7}$/.test(r.playerId)&&!seen.has(r.playerId),"invalid_player");
  requireThat(r.week===g.week&&r.gameStartAt===g.startAt,"row_game_mismatch");
  requireThat((r.team===g.away&&r.opponent===g.home)||(r.team===g.home&&r.opponent===g.away),"row_team_mismatch");
  requireThat(r.stats&&typeof r.stats==="object"&&Object.keys(r.stats).sort().join()===[...STATS].sort().join(),"invalid_stat");
  requireThat(STATS.every(k=>Number.isSafeInteger(r.stats[k])&&Math.abs(r.stats[k])<=32767&&(!NONNEG.has(k)||r.stats[k]>=0)),"invalid_stat");
  requireThat(r.stats.completions<=r.stats.attempts&&r.stats.fg_made<=r.stats.fg_att&&r.stats.pat_made<=r.stats.pat_att,"invalid_stat");
  seen.add(r.playerId);perTeam[r.team]++;
  const row={gsisId:r.playerId,team:r.team,opponent:r.opponent};
  for(const k of STATS)row[k]=r.stats[k];
  players.push(row);
 }
 requireThat(perTeam[g.away]>0&&perTeam[g.home]>0,"incomplete_game");
 return {game_id:id,season:d.season,week:g.week,away_team:g.away,home_team:g.home,start_at:g.startAt,espn_event_id:g.espnEventId,
  source:SOURCE,observed_at:d.observedAt,archive_key:DIR+"/"+s.name,archive_sha256:s.sha256,player_rows:players.length,
  teams:[{team:g.away,isHome:false,playerRows:perTeam[g.away]},{team:g.home,isHome:true,playerRows:perTeam[g.home]}],players};
}
function latest(files,season,now=Date.now()){
 let best=null;
 for(const {name,bytes} of files){
  const s=snapshot(name,bytes,now);
  if(s.doc.season===season&&(!best||s.doc.observedAt>best.doc.observedAt))best=s;
 }
 requireThat(best,"season_missing");
 return best;
}
function buildBatch(s,{offset=0,limit=100}={}){
 requireThat(Number.isSafeInteger(offset)&&offset>=0&&offset<=400&&Number.isSafeInteger(limit)&&limit>=1&&limit<=100,"invalid_batch");
 const d=s.doc,observed=Date.parse(d.observedAt),byGame=new Map();
 for(const r of d.playerRows){if(!byGame.has(r.gameId))byGame.set(r.gameId,[]);byGame.get(r.gameId).push(r);}
 const ids=new Set(d.games.map(g=>g.gameId));
 requireThat(ids.size===d.games.length,"duplicate_game");
 const result={kind:"restricted_neon_nfl_player_game_batch_v1",season:d.season,archiveKey:DIR+"/"+s.name,observedAt:d.observedAt,
  offset,nextOffset:offset,gamesInArchive:d.games.length,unsettledOrIncomplete:0,orphanPlayerRows:0,settledGames:0,scanned:0,eligible:0,
  teamRows:0,playerRows:0,rejected:{},paidRequests:0,records:[]};
 for(const [g,rows] of byGame)if(!ids.has(g))result.orphanPlayerRows+=rows.length;
 const settled=d.games.filter(g=>g.completedScoreObserved===true&&clock(g.startAt)&&Date.parse(g.startAt)+SETTLE_MS<=observed)
  .sort((a,b)=>a.gameId<b.gameId?-1:a.gameId>b.gameId?1:0);
 result.settledGames=settled.length;result.unsettledOrIncomplete=d.games.length-settled.length;
 for(const g of settled.slice(offset,offset+limit)){
  result.scanned++;result.nextOffset++;
  try{result.records.push(gameRecord(s,g,byGame.get(g.gameId)??[]));}
  catch(e){const c=/^[a-z_]+$/.test(e.message)?e.message:"invalid_archive";result.rejected[c]=(result.rejected[c]??0)+1;}
 }
 if(result.orphanPlayerRows)result.rejected.orphan_player_rows=result.orphanPlayerRows;
 result.eligible=result.records.length;result.teamRows=result.records.length*2;result.playerRows=result.records.reduce((n,x)=>n+x.player_rows,0);
 return result;
}
function readDir(dir=DIR){
 return readdirSync(dir).filter(n=>n.endsWith(".json")).sort().map(name=>({name,bytes:readFileSync(path.join(dir,name))}));
}
if(require.main===module){
 try{
  const args=process.argv.slice(2),season=Number(args[0]||2025),offset=Number(args[1]||0),limit=Number(args[2]||100),output=args[3];
  const t=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date()).map(x=>[x.type,x.value])),minute=+t.hour*60+ +t.minute;
  if(minute>=350&&minute<=460||minute>=530&&minute<=640)throw Error("protected_window");
  const r=buildBatch(latest(readDir(),season),{offset,limit});
  const {records,...summary}=r;
  if(output)writeFileSync(output,JSON.stringify(r),{mode:0o600,flag:"wx"});
  console.log(JSON.stringify(summary));
  if(Object.keys(r.rejected).length)process.exitCode=1;
 }catch(e){console.error(JSON.stringify({status:"archive_intake_failed",code:/^[a-z_]+$/.test(e.message)?e.message:"invalid_archive",paidRequests:0}));process.exitCode=1;}
}
module.exports={snapshot,gameRecord,latest,buildBatch,STATS,SETTLE_MS};
