"use strict";
// Prints none=1 when the official NHL schedule lists zero games on every date the calling job reads, otherwise none=0:
// today and tomorrow (Eastern) by default for the pregame context job, or with the argument "yesterday" the previous
// Pacific day for the postgame grading job. An unreachable or malformed schedule prints none=0, so the job still runs
// and still fails on a real source problem. One schedule request; no restricted data.
const {nhlWeek,noNhlGames}=require("./scheduled-direct-prizepicks-morning.cjs");
const dayIn=(timeZone,at)=>new Intl.DateTimeFormat("en-CA",{timeZone,year:"numeric",month:"2-digit",day:"2-digit"}).format(at);
const shift=(d,days)=>new Date(Date.parse(d+"T12:00:00Z")+days*86400000).toISOString().slice(0,10);
function easternDates(at){const d=dayIn("America/New_York",at);return [d,shift(d,1)];}
const previousPacificDate=at=>[shift(dayIn("America/Los_Angeles",at),-1)];
async function noGames({now=new Date(),schedule=nhlWeek,datesOf=easternDates}={}){
 const dates=datesOf(now);let week;try{week=await schedule(dates[0]);}catch{return {dates,none:false,status:"schedule_unavailable"};}
 const none=dates.every(d=>noNhlGames(week,d));return {dates,none,status:none?"no_official_games":"games_scheduled_or_schedule_unverified"};
}
if(require.main===module)noGames({datesOf:process.argv[2]==="yesterday"?previousPacificDate:easternDates}).then(r=>{console.error(JSON.stringify(r));console.log("none="+(r.none?1:0));});
module.exports={noGames,easternDates,previousPacificDate};
