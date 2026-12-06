"use strict";
// Read-only, counts-only diagnosis of the NBA schedule/identity path used by the morning identity context. Free public sources only;
// no board is downloaded and nothing is archived. Output contains HTTP statuses, counts and error classes, never rows.
const {links}=require("./nba-public-schedule-corroboration.cjs");
const {previewLinks,espnGames,collect}=require("./nba-official-preview-schedule.cjs");
const UA="NBA schedule research/1.0";
const et=t=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
async function probe(url,accept){const o={status:null,bytes:0,error:null,text:null};
 try{const r=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(20000),headers:{Accept:accept,"User-Agent":UA}});o.status=r.status;const t=await r.text();o.bytes=t.length;o.text=t;}catch(e){o.error=/abort|timeout/i.test(e.message)?"timeout":"network";}
 return o;}
async function run(at=new Date().toISOString()){
 const date=et(at),out={kind:"nba_identity_diagnosis_v1",at,date,stages:{}};
 const cdn=await probe("https://cdn.nba.com/static/json/staticData/scheduleLeagueV2.json","application/json");
 out.stages.cdnSchedule={status:cdn.status,error:cdn.error};
 const page=await probe("https://www.nba.com/games?date="+date,"text/html");
 out.stages.nbaGamesPage={status:page.status,error:page.error,bytes:page.bytes};
 if(page.text){try{out.stages.nbaGamesPage.gameLinks=links(page.text).size;out.stages.nbaGamesPage.previewLinks=previewLinks(page.text).size;}catch(e){out.stages.nbaGamesPage.parseError=String(e.message).slice(0,60);}}
 const espn=await probe("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates="+date.replace(/-/g,"")+"&limit=100","application/json");
 out.stages.espnScoreboard={status:espn.status,error:espn.error};
 if(espn.text){try{const d=JSON.parse(espn.text);out.stages.espnScoreboard.events=d.events?.length??0;out.stages.espnScoreboard.upcomingEligible=espnGames(d,date,at).length;}catch(e){out.stages.espnScoreboard.parseError=String(e.message).slice(0,60);}}
 try{const c=await collect(date,at);out.stages.collect={ok:true,games:c.games.length};}catch(e){out.stages.collect={ok:false,error:String(e.message).slice(0,80)};}
 out.conclusion=out.stages.collect.ok?"official_preview_schedule_available":out.stages.cdnSchedule.status===403?"official_schedule_blocked_and_fallback_failed":"fallback_failed";
 return out;
}
if(require.main===module)run().then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error("diagnosis unavailable");process.exitCode=1;});
module.exports={run};
