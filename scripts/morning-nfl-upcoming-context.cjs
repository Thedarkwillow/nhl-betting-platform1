"use strict";
// Restricted-archive integration: merge verified kickoff-weather packets (restricted store) with public DvP factors into an immutable,
// restricted, shadow-only slate context. Weather stays DESCRIPTIVE (flags); the replay showed no accuracy gain, so no weather adjustment is applied.
// Public logs carry counts only. Zero provider requests, zero paid requests, no projection or frozen prediction is touched.
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {readPackets}=require("./morning-nfl-weather-paper.cjs");
const {buildContext}=require("../src/upcoming-context-shadow.cjs");
const key=at=>"morning/nfl-upcoming-context-shadow-v1/"+at.slice(0,10);
const ser=x=>Buffer.from(JSON.stringify(x)+"\n");
function latestWeather(packets){
 const by=new Map();
 for(const p of packets)for(const w of p.rows){const o=by.get(w.gameId);if(!o||Date.parse(w.issuedAt)>Date.parse(o.issuedAt))by.set(w.gameId,{...w,packet:p.hash});}
 return by;
}
async function run({archive,at=new Date().toISOString(),games,history,validation}){
 const packets=await readPackets(archive,at),weather=latestWeather(packets);
 const ctx=buildContext({games,history,weatherByGameId:Object.fromEntries(weather),validation,asOf:at});
 for(const g of ctx.games)if(weather.has(g.gameId))g.weather.packet=weather.get(g.gameId).packet;
 const payload=ser({kind:"restricted_nfl_upcoming_context_shadow_v1",weatherDescriptiveOnly:true,...ctx}),hash=sha(payload);
 await immutable(archive,key(at)+"/"+hash+".json",payload);
 const verified=ctx.games.filter(g=>g.weather.status==="verified_forecast").length;
 return {status:"upcoming_context_readback_verified",sha256:hash,packetsRead:packets.length,upcomingGames:ctx.games.length,weatherVerifiedGames:verified,
  weatherFlaggedGames:ctx.games.filter(g=>g.weather.flags.length).length,gamesWithoutVerifiedForecast:ctx.games.length-verified,marketsValidated:Object.values(ctx.marketValidation).filter(v=>v==="validated_retrospective").length,
  paidRequests:0,providerRequests:0,rawRowsPublished:0};
}
if(require.main===module)(async()=>{
 const fs=require("node:fs"),path=require("node:path"),{games}=require("./build-upcoming-context-shadow.cjs"),{load}=require("./evaluate-position-defense.cjs");
 const validation=JSON.parse(fs.readFileSync(path.join(__dirname,"../research/position-defense-evaluation-v1/report.json"),"utf8"));
 console.log(JSON.stringify(await run({archive:archiveFrom(process.env),games:games(),history:load().rows,validation})));
})().catch(()=>{console.error("NFL upcoming context unavailable");process.exitCode=1;});
module.exports={run,latestWeather,key};
