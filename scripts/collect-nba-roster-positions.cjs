"use strict";
// Season-level NBA roster positions from the official NBA Stats commonteamroster endpoint, stored with provenance in restricted
// storage. A position here is the label the league published on that team's roster for that season; it is NOT a date-effective
// history and must never be replaced by a player's current position. Probe mode prints status and schema/counts only.
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const BASE="morning/nba-roster-positions/v1";
const TEAM_IDS=Array.from({length:30},(_,i)=>1610612737+i);
const SEASONS=["2026-27","2025-26","2024-25","2023-24"];
const HEADERS={"User-Agent":"Mozilla/5.0 (compatible; research-collector)","Accept":"application/json","Referer":"https://www.nba.com/","Origin":"https://www.nba.com"};
const url=(team,season)=>"https://stats.nba.com/stats/commonteamroster?LeagueID=00&Season="+season+"&TeamID="+team;
async function fetchRoster(client,team,season){
 const r=await client(url(team,season),{headers:HEADERS,redirect:"error",signal:AbortSignal.timeout(25000)});
 if(!r.ok)throw Error("http_"+r.status);
 const j=JSON.parse(Buffer.from(await r.arrayBuffer()));
 const set=(j.resultSets??[]).find(x=>x.name==="CommonTeamRoster");
 if(!set||!Array.isArray(set.headers)||!Array.isArray(set.rowSet))throw Error("schema");
 const h=Object.fromEntries(set.headers.map((n,i)=>[n,i]));
 for(const k of ["PLAYER_ID","POSITION","SEASON","TeamID"])if(h[k]===undefined)throw Error("schema");
 const rows=set.rowSet.map(x=>({playerId:x[h.PLAYER_ID],position:x[h.POSITION]||null,season:x[h.SEASON],teamId:x[h.TeamID]}));
 if(rows.some(r=>!Number.isSafeInteger(r.playerId)||String(r.season)!==season.slice(0,4)||r.teamId!==team))throw Error("scope");
 return rows;
}
async function probe(client){const out={};for(const [team,season] of [[1610612747,"2023-24"],[1610612747,"2025-26"]]){
 try{const rows=await fetchRoster(client,team,season),c={};for(const r of rows)c[r.position??"null"]=(c[r.position??"null"]??0)+1;out[season]={ok:true,rows:rows.length,positions:c};}catch(e){out[season]={ok:false,error:e.message};}}
 return {kind:"nba_roster_position_probe_v1",endpoints:out};}
async function run({archive,client=fetch,seasons=SEASONS,teams=TEAM_IDS,delayMs=3000,maxRequests=60,now=()=>new Date().toISOString()}){
 const o={kind:"nba_roster_position_run_v1",stored:0,already:0,failures:{},requests:0,stoppedBy:null,rows:0,nullPositions:0};
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 for(const season of seasons)for(const team of teams){
  const key=BASE+"/"+season+"/"+team+".json";
  if(await archive.read(key,{missingOk:true})){o.already++;continue;}
  if(o.requests>=maxRequests){o.stoppedBy="request_cap";return o;}
  if(o.requests&&delayMs)await pause(delayMs);o.requests++;
  try{const rows=await fetchRoster(client,team,season);
   const bytes=Buffer.from(JSON.stringify({kind:"nba_roster_positions_v1",season,teamId:team,observedAt:now(),source:"official NBA Stats commonteamroster",semantics:"season-level roster position label; not date-effective",rows})+"\n");
   await immutable(archive,key,bytes);o.stored++;o.rows+=rows.length;o.nullPositions+=rows.filter(r=>!r.position).length;
  }catch(e){const k=/^(http_\d+|schema|scope)$/.test(e.message)?e.message:/abort|timeout|fetch/i.test(e.message)?"timeout_or_network":"failed";o.failures[k]=(o.failures[k]??0)+1;
   if(/^http_(401|403|429)$/.test(e.message)||o.failures.timeout_or_network>=3){o.stoppedBy=k;return o;}}
 }
 return o;
}
if(require.main===module){
 const mode=process.argv[2];
 (mode==="probe"?probe(fetch):run({archive:archiveFrom(process.env)})).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error("nba roster positions unavailable");process.exitCode=1;});
}
module.exports={fetchRoster,probe,run,url,TEAM_IDS,sha};
