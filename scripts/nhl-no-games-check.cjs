"use strict";
// Prints none=1 when the official NHL schedule lists zero games on both Eastern dates the pregame context job reads
// (today and tomorrow), otherwise none=0. An unreachable or malformed schedule prints none=0, so the job still runs
// and still fails on a real source problem. One schedule request; no restricted data.
const {nhlWeek,noNhlGames}=require("./scheduled-direct-prizepicks-morning.cjs");
function easternDates(at){
 const d=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(at);
 return [d,new Date(Date.parse(d+"T12:00:00Z")+86400000).toISOString().slice(0,10)];
}
async function noGames({now=new Date(),schedule=nhlWeek}={}){
 const dates=easternDates(now);let week;try{week=await schedule(dates[0]);}catch{return {dates,none:false,status:"schedule_unavailable"};}
 const none=dates.every(d=>noNhlGames(week,d));return {dates,none,status:none?"no_official_games":"games_scheduled_or_schedule_unverified"};
}
if(require.main===module)noGames().then(r=>{console.error(JSON.stringify(r));console.log("none="+(r.none?1:0));});
module.exports={noGames,easternDates};
