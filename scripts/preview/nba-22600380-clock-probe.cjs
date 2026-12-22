"use strict";
// Temporary read-only probe: why is official NBA game 22600380 refused? Prints public schedule facts, frozen clocks and counts.
const {todaysRows}=require("../challenger-pregame-snapshot.cjs"),{archiveFrom}=require("../morning-board-identity-join.cjs");
const {parsePage}=require("../nba-official-web-boxscore.cjs"),{finalHistory,datedFinalGames}=require("../pickfinder-public-model-validation.cjs");
const get=async u=>{const r=await fetch(u,{signal:AbortSignal.timeout(20000),headers:{"User-Agent":"independent-sport-history/1.0"}});return {status:r.status,text:await r.text()};};
(async()=>{
 const date="2026-12-16",h=await get("https://www.nba.com/games?date="+date),e=await get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=20261216&limit=100");
 const g=datedFinalGames(h.text,JSON.parse(e.text),date,{historicalSeasonTypes:true}).find(x=>x.gameId===22600380);console.log(JSON.stringify({schedule:g}));
 const p=await get("https://www.nba.com/game/"+g.away.toLowerCase()+"-vs-"+g.home.toLowerCase()+"-0022600380/box-score"),why={},d=parsePage(p.text,why);
 console.log(JSON.stringify({http:p.status,parse:why,clock:d&&Object.fromEntries(Object.entries(d.game).filter(([k,v])=>/^game(Time|Et|Status|Code|Id)/.test(k)&&typeof v!=="object")),teams:d&&[d.game.homeTeam,d.game.awayTeam].map(t=>[t.teamTricode,t.score,t.players.length])}));
 const w={},x=d&&finalHistory(d,g,new Date().toISOString(),"a".repeat(64),{why:w});console.log(JSON.stringify({refused:w,rows:x?.rows.length??null}));
 const a=archiveFrom(process.env);for(const day of ["2026-12-15","2026-12-16"]){const n={};for(const r of await todaysRows(a,day))if(r.sport==="NBA"&&Number(r.eventId)===22600380)n[r.startAt]=(n[r.startAt]??0)+1;console.log(JSON.stringify({day,frozenStarts:n}));}
})().catch(e=>{console.error(JSON.stringify({failed:e?.name,reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
