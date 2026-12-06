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
const STALE_MS=6*3600000;
// Evidence state is reported explicitly; a missing or stale upstream receipt never silently becomes "no weather".
function evidence(packets,at){
 if(!packets.length)return {state:"missing",newestReadbackAt:null,ageHours:null};
 const newest=packets.map(p=>p.readbackAt).sort().at(-1),age=Date.parse(at)-Date.parse(newest);
 return {state:age>STALE_MS?"stale":"fresh",newestReadbackAt:newest,ageHours:Math.round(age/36e5*10)/10};
}
async function run({archive,at=new Date().toISOString(),games,history,validation,requireFresh=false}){
 const packets=await readPackets(archive,at),weather=latestWeather(packets),ev=evidence(packets,at);
 if(requireFresh&&ev.state!=="fresh")return {status:"skipped_upstream_weather_receipt_"+ev.state,weatherEvidence:ev,written:false,paidRequests:0,providerRequests:0,rawRowsPublished:0};
 // Idempotency: identical upstream packets for the same day were already processed, so do not write a second artifact.
 const inputsDigest=sha(Buffer.from(JSON.stringify([packets.map(p=>p.hash).sort(),games.map(g=>g.gameId).sort()])));
 const marker=key(at)+"/inputs-"+inputsDigest+".done";
 if(requireFresh&&await archive.read(marker,{missingOk:true}))return {status:"already_processed_identical_inputs",inputsDigest,weatherEvidence:ev,written:false,paidRequests:0,providerRequests:0,rawRowsPublished:0};
 const ctx=buildContext({games,history,weatherByGameId:Object.fromEntries(weather),validation,asOf:at});
 for(const g of ctx.games)if(weather.has(g.gameId))g.weather.packet=weather.get(g.gameId).packet;
 const payload=ser({kind:"restricted_nfl_upcoming_context_shadow_v1",weatherDescriptiveOnly:true,...ctx}),hash=sha(payload);
 await immutable(archive,key(at)+"/"+hash+".json",payload);
 await immutable(archive,marker,Buffer.from(JSON.stringify({kind:"nfl_upcoming_context_inputs_marker_v1",inputsDigest,artifact:hash})+"\n"));
 const verified=ctx.games.filter(g=>g.weather.status==="verified_forecast").length;
 return {status:"upcoming_context_readback_verified",sha256:hash,inputsDigest,weatherEvidence:ev,written:true,packetsRead:packets.length,upcomingGames:ctx.games.length,weatherVerifiedGames:verified,
  weatherFlaggedGames:ctx.games.filter(g=>g.weather.flags.length).length,gamesWithoutVerifiedForecast:ctx.games.length-verified,marketsValidated:Object.values(ctx.marketValidation).filter(v=>v==="validated_retrospective").length,
  paidRequests:0,providerRequests:0,rawRowsPublished:0};
}
if(require.main===module)(async()=>{
 const fs=require("node:fs"),path=require("node:path"),{games}=require("./build-upcoming-context-shadow.cjs"),{load}=require("./evaluate-position-defense.cjs");
 const validation=JSON.parse(fs.readFileSync(path.join(__dirname,"../research/position-defense-evaluation-v1/report.json"),"utf8"));
 console.log(JSON.stringify(await run({archive:archiveFrom(process.env),games:games(),history:load().rows,validation,requireFresh:process.env.REQUIRE_FRESH_WEATHER==="1"})));
})().catch(()=>{console.error("NFL upcoming context unavailable");process.exitCode=1;});
module.exports={run,latestWeather,key,evidence};
