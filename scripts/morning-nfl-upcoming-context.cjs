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
const STALE_MS=6*3600000,ISSUE_MS=24*3600000;
const dt=Date.parse,aliases={JAC:"JAX",LA:"LAR",WSH:"WAS",AZ:"ARI"},team=x=>aliases[x]??x;
const scheduleScope=g=>[g.gameId,dt(g.startAt),team(g.home),team(g.away),g.completedScoreObserved===true];
const weatherScope=w=>[w.gameId,dt(w.eventStartsAt),team(w.team),team(w.opponent),false];
const scopeKey=x=>JSON.stringify(x);
const validScope=x=>typeof x[0]==="string"&&x[0]&&Number.isFinite(x[1])&&[x[2],x[3]].every(v=>typeof v==="string"&&v.length>0)&&x[2]!==x[3];
function exactWeather(packets,games,at){
 const t=dt(at),scopes=new Map(),ambiguous=new Set(),by=new Map(),conflicts=new Set();
 const diagnostics={exactFreshGames:0,scopeMismatchRows:0,staleRows:0,conflictingGames:0};
 for(const g of games){
  const scope=scheduleScope(g),old=scopes.get(g.gameId);
  if(!validScope(scope)){ambiguous.add(g.gameId);continue;}
  if(old&&scopeKey(old)!==scopeKey(scope))ambiguous.add(g.gameId);
  scopes.set(g.gameId,scope);
 }
 for(const p of packets)for(const w of p.rows){
  const scope=scopes.get(w.gameId);
  if(!scope||ambiguous.has(w.gameId)||!(scope[1]>t+900000)||scopeKey(scope)!==scopeKey(weatherScope(w))){
   diagnostics.scopeMismatchRows++;continue;
  }
  const receipt=dt(p.readbackAt),issued=dt(w.issuedAt);
  if(!(receipt<=t&&t-receipt<=STALE_MS&&issued<=receipt&&t-issued<=ISSUE_MS)){
   diagnostics.staleRows++;continue;
  }
  const old=by.get(w.gameId),record={...w,packet:p.hash,readbackAt:p.readbackAt};
  // Only identical same-issue forecasts can be deduplicated. An unresolved
  // conflicting same-issue forecast cannot be selected by receipt order.
  if(old&&dt(old.issuedAt)===issued){
   if(old.forecastDigest!==w.forecastDigest||["windMinMph","windMaxMph","temperatureF","precipitationProbabilityPct","precipitationType","roofExposure","hourStart","hourEnd","stadiumId"].some(k=>old[k]!==w[k]))conflicts.add(w.gameId);
   else if(receipt>dt(old.readbackAt))by.set(w.gameId,record);
  }else if(!old||issued>dt(old.issuedAt)){by.set(w.gameId,record);conflicts.delete(w.gameId);}
 }
 for(const id of conflicts)by.delete(id);
 diagnostics.conflictingGames=new Set([...ambiguous,...conflicts]).size;
 diagnostics.exactFreshGames=by.size;
 return {weather:by,diagnostics};
}
// Evidence state is reported explicitly; a missing or stale upstream receipt never silently becomes "no weather".
function evidence(packets,at){
 if(!packets.length)return {state:"missing",newestReadbackAt:null,ageHours:null};
 const newest=packets.map(p=>p.readbackAt).sort().at(-1),age=Date.parse(at)-Date.parse(newest);
 return {state:age>STALE_MS?"stale":"fresh",newestReadbackAt:newest,ageHours:Math.round(age/36e5*10)/10};
}
async function run({archive,at=new Date().toISOString(),games,history,validation,requireFresh=false}){
 const packets=await readPackets(archive,at),{weather,diagnostics}=exactWeather(packets,games,at),ev={...evidence(packets,at),...diagnostics};
 if(requireFresh&&ev.state!=="fresh")return {status:"skipped_upstream_weather_receipt_"+ev.state,weatherEvidence:ev,written:false,paidRequests:0,providerRequests:0,rawRowsPublished:0};
 if(requireFresh&&!weather.size)return {status:"skipped_upstream_weather_receipt_no_exact_fresh_forecast",weatherEvidence:ev,written:false,paidRequests:0,providerRequests:0,rawRowsPublished:0};
 // Scope and accepted receipt identity matter; a corrected clock/teams or an
 // expired per-game receipt must not reuse an older immutable marker.
 const inputsDigest=sha(Buffer.from(JSON.stringify(["exact_game_weather_v2",games.map(g=>scopeKey(scheduleScope(g))).sort(),
  [...weather].map(([id,w])=>[id,w.packet,w.readbackAt]).sort((a,b)=>a[0].localeCompare(b[0]))])));
 const marker=key(at)+"/inputs-"+inputsDigest+".done";
 if(requireFresh&&await archive.read(marker,{missingOk:true}))return {status:"already_processed_identical_inputs",inputsDigest,weatherEvidence:ev,written:false,paidRequests:0,providerRequests:0,rawRowsPublished:0};
 const ctx=buildContext({games,history,weatherByGameId:Object.fromEntries(weather),validation,asOf:at});
 for(const g of ctx.games)if(weather.has(g.gameId))g.weather.packet=weather.get(g.gameId).packet;
 const payload=ser({kind:"restricted_nfl_upcoming_context_shadow_v1",weatherDescriptiveOnly:true,...ctx}),hash=sha(payload);
 await immutable(archive,key(at)+"/"+hash+".json",payload);
 await immutable(archive,marker,Buffer.from(JSON.stringify({kind:"nfl_upcoming_context_inputs_marker_v2",inputsDigest,artifact:hash})+"\n"));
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
module.exports={run,latestWeather,key,evidence,exactWeather};
