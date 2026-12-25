"use strict";
// Official NBA (cdn.nba.com) final box scores -> restricted storage. Stores per-player minutes, FGA/FGM, FTA/FTM, turnovers, 3PA,
// points, rebounds, assists and the game's STARTER flag/position label, plus team totals and a player-sum reconciliation.
// Position is only published by the league for starters, per game; it is recorded as that game's label and is never filled from
// a player's current position. Bench players have position null. Raw JSON is not republished; counts-only logs.
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const BASE="morning/nba-official-boxscore/v1";
const SEASON_GAMES=1230;
const HEADERS={Accept:"application/json","User-Agent":"nhl-betting-platform-research/1.0 (+https://github.com/Thedarkwillow/nhl-betting-platform1)"};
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
const HOLD_MS=72*3600000,DAY_MS=24*3600000;
// Deployment bridge: ordinary GitHub job 160022528428 logged schedule_http_403
// at this time before a durable schedule hold existed. Do not replay that
// recent denial merely to initialize the new archive. It is a dated hold,
// NOT an immutable archive receipt, and does not certify any source facts.
const DEPLOYMENT_DENIAL_AT="2026-12-25T09:29:34.153Z";
const holdKey=t=>BASE+"/schedule-denial/"+new Date(t).toISOString().slice(0,10)+".json";
const denialStatus=s=>[401,403,429].includes(s);
// A schedule authorization/throttle denial is not a missing individual game.
// Recheck the immutable UTC-day receipts across the full hold interval.
async function scheduleHold(archive,t){
 if(!Number.isFinite(t))throw Error("schedule_hold_clock");
 let held=false;
 for(let d=0;d<=3;d++){
  const k=holdKey(t-d*DAY_MS),raw=await archive.read(k,{missingOk:true});
  if(raw===null||raw===undefined)continue;
  if(!Buffer.isBuffer(raw))throw Error("schedule_hold_receipt");
  const x=JSON.parse(raw),observed=Date.parse(x.observedAt);
  if(x.kind!=="nba_cdn_schedule_denial_v1"||x.route!==SCHEDULE||!denialStatus(x.status)||!Number.isFinite(observed)||observed>t||holdKey(observed)!==k)throw Error("schedule_hold_receipt");
  if(t-observed<HOLD_MS)held=true;
 }
 return held;
}
// Final regular-season game IDs from the official schedule, newest first. The CDN retains only recent live-data files, so this
// builds a forward archive; history older than the retention window returns 403 and ends the run after five consecutive misses.
function finals(doc){
 const out=[];for(const d of doc?.leagueSchedule?.gameDates??[])for(const g of d.games??[])
  if(g.gameStatus===3&&/^002\d{7}$/.test(g.gameId??"")&&Date.parse(g.gameDateTimeUTC)>0)out.push({id:g.gameId,at:Date.parse(g.gameDateTimeUTC)});
 return out.sort((x,y)=>y.at-x.at).map(x=>x.id);
}
async function run({archive,client=fetch,maxGames=60,maxRequests=120,delayMs=1200,now=()=>new Date().toISOString(),priorDenialAt=null}){
 const o={kind:"nba_official_boxscore_run_v1",stored:0,already:0,notFinal:0,failures:{},requests:0,scheduleRequests:0,holdReadbackVerified:false,stoppedBy:null,starters:0,startersWithPosition:0,reconciled:{games:0,fga:0,fta:0,pts:0,tov:0},statuses:{},scheduleFinals:0,consecutiveMisses:0};
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 let list;
 try{
  const t=Date.parse(now());
  if(await scheduleHold(archive,t)){o.stoppedBy="schedule_denial_hold";o.holdReadbackVerified=true;return o;}
  if(priorDenialAt!==null){
   const observed=Date.parse(priorDenialAt);
   if(!Number.isFinite(observed)||observed>t)throw Error("schedule_prior_denial_clock");
   if(t-observed<HOLD_MS){o.stoppedBy="schedule_prior_denial_hold";return o;}
  }
 }
 catch{o.stoppedBy="schedule_hold_unverified";return o;}
 try{
  o.scheduleRequests++;
  const r=await client(SCHEDULE,{redirect:"error",signal:AbortSignal.timeout(20000),headers:HEADERS});
  if(!r.ok){
   o.stoppedBy="schedule_http_"+r.status;
   if(denialStatus(r.status)){
    try{
     const observedAt=now(),t=Date.parse(observedAt);
     if(!Number.isFinite(t))throw Error("schedule_hold_clock");
     const receipt=Buffer.from(JSON.stringify({kind:"nba_cdn_schedule_denial_v1",route:SCHEDULE,status:r.status,observedAt})+"\n");
     await immutable(archive,holdKey(t),receipt);o.holdReadbackVerified=true;
    }catch{o.stoppedBy="schedule_denial_hold_write_unverified";}
   }
   return o;
  }
  list=finals(JSON.parse(Buffer.from(await r.arrayBuffer())));
 }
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
else if(require.main===module)run({archive:archiveFrom(process.env),maxGames:Math.min(Number(process.argv[2]||60),100),priorDenialAt:DEPLOYMENT_DENIAL_AT}).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error("nba official boxscores unavailable");process.exitCode=1;});
module.exports={finals,probe,parse,run,gameId,minutes,key};
