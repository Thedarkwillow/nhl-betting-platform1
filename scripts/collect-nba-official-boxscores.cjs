"use strict";
// Official NBA (cdn.nba.com) final box scores -> restricted storage. Stores per-player minutes, FGA/FGM, FTA/FTM, turnovers, 3PA,
// points, rebounds, assists and the game's STARTER flag/position label, plus team totals and a player-sum reconciliation.
// Position is only published by the league for starters, per game; it is recorded as that game's label and is never filled from
// a player's current position. Bench players have position null. Raw JSON is not republished; counts-only logs.
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const BASE="morning/nba-official-boxscore/v1";
const SEASON_GAMES=1230;
const HEADERS={Accept:"application/json","User-Agent":"Mozilla/5.0 (compatible; research-collector)",Referer:"https://www.nba.com/",Origin:"https://www.nba.com"};
const gameId=(season,n)=>"002"+String(season).slice(2)+String(n).padStart(5,"0");
const url=id=>"https://cdn.nba.com/static/json/liveData/boxscore/boxscore_"+id+".json";
const key=id=>BASE+"/"+id+".json";
const minutes=s=>{const m=/^PT(\d+)M(\d+(?:\.\d+)?)S$/.exec(s??"");return m?Math.round((Number(m[1])*60+Number(m[2]))*10)/10:null;};
const num=x=>Number.isFinite(Number(x))&&x!==null&&x!==""?Number(x):null;
function parse(raw,id){
 const j=JSON.parse(raw),g=j.game;
 if(!g||String(g.gameId)!==id||!g.homeTeam||!g.awayTeam)throw Error("schema");
 if(g.gameStatus!==3)return {final:false};
 const teams=[g.awayTeam,g.homeTeam].map(t=>{
  if(!Number.isSafeInteger(t.teamId)||!Array.isArray(t.players))throw Error("schema");
  const players=t.players.map(p=>{const s=p.statistics??{};return {personId:p.personId,played:p.played==="1"||p.played===1,starter:p.starter==="1"||p.starter===1,
   position:(p.position||"").trim()||null,minutes:minutes(s.minutes),fga:num(s.fieldGoalsAttempted),fgm:num(s.fieldGoalsMade),fta:num(s.freeThrowsAttempted),ftm:num(s.freeThrowsMade),
   tov:num(s.turnovers),tpa:num(s.threePointersAttempted),pts:num(s.points),reb:num(s.reboundsTotal),ast:num(s.assists)};});
  if(players.some(p=>!Number.isSafeInteger(p.personId)))throw Error("schema");
  const ts=t.statistics??{},sum=k=>players.reduce((n,p)=>n+(p[k]??0),0);
  const team={fga:num(ts.fieldGoalsAttempted),fta:num(ts.freeThrowsAttempted),tov:num(ts.turnovers),pts:num(ts.points)};
  return {teamId:t.teamId,team,players,reconciliation:{fga:team.fga===sum("fga"),fta:team.fta===sum("fta"),pts:team.pts===sum("pts"),tov:team.tov===null?null:team.tov===sum("tov")}};
 });
 return {final:true,gameDateUTC:g.gameTimeUTC??null,teams};
}
const SCHEDULE="https://cdn.nba.com/static/json/staticData/scheduleLeagueV2.json";
// Final regular-season game IDs from the official schedule, newest first. The CDN retains only recent live-data files, so this
// builds a forward archive; history older than the retention window returns 403 and ends the run after five consecutive misses.
function finals(doc){
 const out=[];for(const d of doc?.leagueSchedule?.gameDates??[])for(const g of d.games??[])
  if(g.gameStatus===3&&/^002\d{7}$/.test(g.gameId??"")&&Date.parse(g.gameDateTimeUTC)>0)out.push({id:g.gameId,at:Date.parse(g.gameDateTimeUTC)});
 return out.sort((x,y)=>y.at-x.at).map(x=>x.id);
}
async function run({archive,client=fetch,maxGames=60,maxRequests=120,delayMs=1200,now=()=>new Date().toISOString()}){
 const o={kind:"nba_official_boxscore_run_v1",stored:0,already:0,notFinal:0,failures:{},requests:0,stoppedBy:null,starters:0,startersWithPosition:0,reconciled:{games:0,fga:0,fta:0,pts:0,tov:0},statuses:{},scheduleFinals:0,consecutiveMisses:0};
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 let list;
 try{const r=await client(SCHEDULE,{redirect:"error",signal:AbortSignal.timeout(20000),headers:HEADERS});if(!r.ok){o.stoppedBy="schedule_http_"+r.status;return o;}list=finals(JSON.parse(Buffer.from(await r.arrayBuffer())));}
 catch{o.stoppedBy="schedule_unavailable";return o;}
 o.scheduleFinals=list.length;
 for(const id of list){
  if(o.stored>=maxGames||o.consecutiveMisses>=5)break;
  if(await archive.read(key(id),{missingOk:true})){o.already++;continue;}
  if(o.requests>=maxRequests){o.stoppedBy="request_cap";return o;}
  if(o.requests&&delayMs)await pause(delayMs);o.requests++;
  try{
   const r=await client(url(id),{redirect:"error",signal:AbortSignal.timeout(20000),headers:HEADERS});
   o.statuses[r.status]=(o.statuses[r.status]??0)+1;
   if(!r.ok){if([401,429].includes(r.status)){o.stoppedBy="http_"+r.status;return o;}if([403,404].includes(r.status)){o.consecutiveMisses++;continue;}throw Error("http_"+r.status);}
   const raw=Buffer.from(await r.arrayBuffer());if(raw.length>6000000)throw Error("source_size");
   const p=parse(raw,id);if(!p.final){o.notFinal++;continue;}
   o.consecutiveMisses=0;
   const rec=Buffer.from(JSON.stringify({kind:"nba_official_boxscore_v1",gameId:id,observedAt:now(),source:"cdn.nba.com liveData boxscore",sourceDigest:sha(raw),semantics:"position = league-published label for starters in this game only; bench null; never current position",gameDateUTC:p.gameDateUTC,teams:p.teams})+"\n");
   await immutable(archive,key(id),rec);o.stored++;
   o.reconciled.games++;for(const t of p.teams){const R=t.reconciliation;for(const k of ["fga","fta","pts"])if(R[k])o.reconciled[k]++;if(R.tov)o.reconciled.tov++;for(const pl of t.players)if(pl.starter){o.starters++;if(pl.position)o.startersWithPosition++;}}
  }catch(e){const k=/^(http_\d+|schema|source_size)$/.test(e.message)?e.message:/abort|timeout|fetch/i.test(e.message)?"timeout_or_network":"failed";o.failures[k]=(o.failures[k]??0)+1;if(o.failures.timeout_or_network>=3){o.stoppedBy="timeout_or_network";return o;}}
 }
 return o;
}
async function probe(client=fetch,seasons=[2026,2025,2024,2023],samples=[1,60,150,250,320,360,420,600,900,1200]){
 const out={};for(const season of seasons){out[season]={};for(const n of samples){const id=gameId(season,n);
  try{const r=await client(url(id),{redirect:"error",signal:AbortSignal.timeout(15000),headers:HEADERS});
   let final=null;if(r.ok){try{final=JSON.parse(Buffer.from(await r.arrayBuffer())).game?.gameStatus??null;}catch{final="unparsed";}}
   out[season][n]=r.ok?"200/status"+final:String(r.status);}catch{out[season][n]="error";}
  await new Promise(x=>setTimeout(x,700));}}
 return {kind:"nba_official_boxscore_probe_v1",statuses:out};}
if(require.main===module&&process.argv[2]==="probe")probe().then(r=>console.log(JSON.stringify(r)));
else if(require.main===module)run({archive:archiveFrom(process.env),maxGames:Math.min(Number(process.argv[2]||60),100)}).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error("nba official boxscores unavailable");process.exitCode=1;});
module.exports={finals,probe,parse,run,gameId,minutes,key};
