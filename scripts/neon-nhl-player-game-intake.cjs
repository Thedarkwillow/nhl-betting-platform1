"use strict";
// Bounded read-only adapter over the existing archive research/pickfinder-public-identity-v1/nhl-final-stat-facts/<sha256>.json
// (official NHL gamecenter box scores written by scripts/pickfinder-public-identity.cjs, claude-models). No provider calls and
// no archive writes. Every file must match its content digest. A game can be observed in several files; only observations made
// at least 72 hours after the start count. If those disagree the game is quarantined (never picked silently); otherwise the
// earliest settled observation is used, so replays are stable as the archive grows. Regular-season games only, sorted by
// game ID, at most 100 per batch from an offset. Names are never read.
const {createHash}=require("node:crypto");
const {readdirSync,readFileSync,writeFileSync}=require("node:fs");
const path=require("node:path");
const DIR="research/pickfinder-public-identity-v1/nhl-final-stat-facts";
const KIND="nhl_official_recent_final_stats_v1";
const SOURCE="api-web.nhle.com gamecenter boxscore";
const SETTLE_MS=72*3600e3;
const SKATER=["assists","blockedShots","goals","hits","points","sog"];
const GOALIE=["goalsAgainst","saves"];
const sha=b=>createHash("sha256").update(b).digest("hex");
const clock=x=>typeof x==="string"&&/Z$/.test(x)&&Number.isFinite(Date.parse(x));
const code=x=>typeof x==="string"&&/^[A-Z]{3}$/.test(x);
const count=x=>Number.isSafeInteger(x)&&x>=0&&x<=32767;
function requireThat(ok,c){if(!ok)throw Error(c);}
function snapshot(name,bytes,now=Date.now()){
 requireThat(/^[a-f0-9]{64}\.json$/.test(name)&&sha(bytes)===name.slice(0,64),"archive_digest");
 const d=JSON.parse(bytes.toString("utf8"));
 requireThat(d.kind===KIND&&Array.isArray(d.games),"source_identity");
 requireThat(clock(d.observedAt)&&Date.parse(d.observedAt)<=now,"source_clock");
 return {name,sha256:name.slice(0,64),doc:d};
}
function toi(x){
 const m=typeof x==="string"&&/^(\d{1,3}):([0-5]\d)$/.exec(x);
 requireThat(m,"invalid_toi");
 const s=+m[1]*60+ +m[2];requireThat(s<=7200,"invalid_toi");return s;
}
const canonical=rows=>JSON.stringify(rows.map(r=>[r.playerId,r.team,r.toi,r.appeared,r.listedGamePosition??null,
 Object.keys(r.stats||{}).sort().map(k=>[k,r.stats[k]])]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0));
function gameRecord(o){
 const {snap,game:g}=o,e=g.event;
 requireThat(e&&e.sport==="nhl"&&e.namespace==="nhl:official"&&e.status==="post"&&e.completed===true,"game_not_final");
 requireThat(typeof e.eventId==="string"&&/^20\d{2}02\d{4}$/.test(e.eventId),"game_scope");
 requireThat(clock(e.startAt)&&clock(g.observedAt)&&Date.parse(g.observedAt)<=Date.parse(snap.doc.observedAt),"game_clock");
 requireThat(typeof g.sourceDigest==="string"&&/^[0-9a-f]{64}$/.test(g.sourceDigest),"source_digest");
 requireThat(Array.isArray(e.teams)&&e.teams.length===2,"invalid_teams");
 const home=e.teams.find(t=>t.homeAway==="home"),away=e.teams.find(t=>t.homeAway==="away");
 requireThat(home&&away&&code(home.abbr)&&code(away.abbr)&&home.abbr!==away.abbr&&home.id===home.abbr&&away.id===away.abbr,"invalid_teams");
 const teams=[away.abbr,home.abbr],seen=new Set(),skaters=[],goalies=[],per={[away.abbr]:{s:0,g:0},[home.abbr]:{s:0,g:0}};
 requireThat(Array.isArray(g.rows),"invalid_rows");
 for(const r of g.rows){
  requireThat(typeof r.playerId==="string"&&/^\d{7}$/.test(r.playerId)&&!seen.has(r.playerId),"invalid_player");
  requireThat(teams.includes(r.team),"row_team_mismatch");
  requireThat(r.appeared===true,"not_appeared");
  const opponent=r.team===away.abbr?home.abbr:away.abbr,keys=Object.keys(r.stats||{}).sort().join(),s=r.stats,pos=r.listedGamePosition??null;
  if(keys===SKATER.join()){
   requireThat(SKATER.every(k=>count(s[k])),"invalid_stat");
   requireThat(s.points===s.goals+s.assists,"invalid_stat");// official credit can exceed SOG (deflections), so no goals<=sog guard
   requireThat(pos===null||["C","L","R","D"].includes(pos),"invalid_position");
   skaters.push({playerId:r.playerId,team:r.team,opponent,position:pos,toiSeconds:toi(r.toi),goals:s.goals,assists:s.assists,
    points:s.points,shotsOnGoal:s.sog,hits:s.hits,blockedShots:s.blockedShots});per[r.team].s++;
  }else if(keys===GOALIE.join()){
   requireThat(GOALIE.every(k=>count(s[k])),"invalid_stat");
   requireThat(pos===null||pos==="G","invalid_position");
   goalies.push({playerId:r.playerId,team:r.team,opponent,toiSeconds:toi(r.toi),saves:s.saves,goalsAgainst:s.goalsAgainst});per[r.team].g++;
  }else throw Error("invalid_stat");
  seen.add(r.playerId);
 }
 requireThat(teams.every(t=>per[t].s>0&&per[t].g>=1&&per[t].g<=3),"incomplete_game");
 return {game_id:e.eventId,season:+e.eventId.slice(0,4),away_team:away.abbr,home_team:home.abbr,start_at:e.startAt,source:SOURCE,
  source_response_sha256:g.sourceDigest,observed_at:g.observedAt,archive_key:DIR+"/"+snap.name,archive_sha256:snap.sha256,
  player_rows:skaters.length+goalies.length,
  teams:[{team:away.abbr,isHome:false,skaterRows:per[away.abbr].s,goalieRows:per[away.abbr].g},
   {team:home.abbr,isHome:true,skaterRows:per[home.abbr].s,goalieRows:per[home.abbr].g}],skaters,goalies};
}
function observations(files,now=Date.now()){
 const byGame=new Map();
 for(const {name,bytes} of files){
  const snap=snapshot(name,bytes,now);
  for(const game of snap.doc.games){
   const id=game?.event?.eventId;requireThat(typeof id==="string","game_scope");
   if(!byGame.has(id))byGame.set(id,[]);byGame.get(id).push({snap,game});
  }
 }
 return byGame;
}
function buildBatch(byGame,{offset=0,limit=100,season=null}={}){
 requireThat(Number.isSafeInteger(offset)&&offset>=0&&offset<=10000&&Number.isSafeInteger(limit)&&limit>=1&&limit<=100,"invalid_batch");
 requireThat(season===null||(Number.isSafeInteger(season)&&season>=2000&&season<=2100),"invalid_batch");
 const result={kind:"restricted_neon_nhl_player_game_batch_v1",season,offset,nextOffset:offset,gamesInArchive:0,observations:0,
  nonRegularSeason:0,unsettled:0,settledGames:0,scanned:0,eligible:0,skaterRows:0,goalieRows:0,rejected:{},paidRequests:0,records:[]};
 const settled=[];
 for(const [id,obs] of byGame){
  if(season!==null&&+id.slice(0,4)!==season)continue;
  result.gamesInArchive++;result.observations+=obs.length;
  if(!/^20\d{2}02\d{4}$/.test(id)){result.nonRegularSeason++;continue;}
  const ok=obs.filter(o=>clock(o.game.observedAt)&&clock(o.game.event?.startAt)&&Date.parse(o.game.event.startAt)+SETTLE_MS<=Date.parse(o.game.observedAt));
  if(!ok.length){result.unsettled++;continue;}
  ok.sort((a,b)=>a.game.observedAt<b.game.observedAt?-1:a.game.observedAt>b.game.observedAt?1:a.snap.name<b.snap.name?-1:1);
  settled.push({id,ok});
 }
 settled.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);result.settledGames=settled.length;
 for(const {ok} of settled.slice(offset,offset+limit)){
  result.scanned++;result.nextOffset++;
  try{
   requireThat(new Set(ok.map(o=>canonical(Array.isArray(o.game.rows)?o.game.rows:[]))).size===1,"conflicting_observations");
   result.records.push(gameRecord(ok[0]));
  }catch(e){const c=/^[a-z_]+$/.test(e.message)?e.message:"invalid_archive";result.rejected[c]=(result.rejected[c]??0)+1;}
 }
 result.eligible=result.records.length;
 result.skaterRows=result.records.reduce((n,x)=>n+x.skaters.length,0);result.goalieRows=result.records.reduce((n,x)=>n+x.goalies.length,0);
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
module.exports={snapshot,observations,gameRecord,buildBatch,toi,SETTLE_MS,DIR};
