"use strict";
const t=require("node:test"),a=require("node:assert/strict"),{parseHourly}=require("../src/nfl-nws-pregame-weather-v1.cjs");
const m=require("../scripts/morning-nfl-weather-paper.cjs"),{evaluate}=require("../src/morning-paper-calibration.cjs");
const at="2026-11-29T16:00:00Z",obs="2026-11-29T14:00:00Z",issue="2026-11-29T12:00:00Z",start="2026-11-30T01:20:00.000Z",id="2026_12_LV_CLE",digest="a".repeat(64);
const game={gameId:id,team:"CLE",opponent:"LV",eventStartsAt:start,roof:"outdoors",stadiumId:"CLE00",stadiumName:"Huntington Bank Field"};
const v={stadiumId:game.stadiumId,stadiumName:game.stadiumName,verified:true};
const p={startTime:"2026-11-30T01:00:00Z",endTime:"2026-11-30T02:00:00Z",windSpeed:"20 to 30 mph",temperature:21,temperatureUnit:"F",
 shortForecast:"Snow Showers",probabilityOfPrecipitation:{value:80}};
const w={...parseHourly([p],game,v,obs,issue),forecastDigest:digest,gameId:id};
const hist=market=>Array.from({length:8},(_,i)=>({sport:"NFL",market,playerId:"1",eventId:"prior"+i,officialFinal:true,value:market==="fg_made"?2:200,
 startAt:"2026-11-"+String(i+1).padStart(2,"0")+"T16:00:00Z",availableAt:"2026-11-"+String(i+8).padStart(2,"0")+"T21:00:00Z"}));
const row={sport:"NFL",market:"passing_yards",period:"full_game",team:"LV",opponent:"CLE",eventId:id,playerId:"1",startAt:start,line:200};
const data={hash:digest,readbackAt:obs,rows:[w]};
t("NWS validates exact kickoff hour, units and weather forecast chronology",()=>{
 a.deepEqual([w.windMinMph,w.windMaxMph,w.temperatureF,w.precipitationType],[20,30,21,"wintry"]);
 a.equal(w.precipitationMm,null);a.equal(parseHourly([p,p],game,v,obs,issue),null);
 a.equal(parseHourly([p],game,v,obs,at),null);a.equal(parseHourly([p],game,{...v,verified:false},obs,issue),null);
 a.equal(m.factor({...w,windMinMph:3,windMaxMph:3,precipitationProbabilityPct:10},"passing_yards"),1);
});
const CSV="season,game_type,game_id,gameday,gametime,home_team,away_team,home_score,away_score,roof,stadium_id,stadium,a,b,c,d,e,f,g,h\n"+
 "2026,REG,2026_12_LV_CLE,2026-11-29,20:20,CLE,LV,,,outdoors,CLE00,Huntington Bank Field,,,,,,,,\n"+
 "2026,REG,2026_12_NE_LAC,2026-11-29,16:05,LAC,NE,,,dome,LOS01,SoFi Stadium,,,,,,,,\n"+
 "2026,REG,2026_12_WAS_ARI,2026-11-29,16:25,ARI,WAS,,,,PHO00,State Farm Stadium,,,,,,,,\n";
const ident=(eventId,startAt,teams)=>({sport:"NFL",eventId,startAt,observedAt:issue,teams:teams.map(code=>({code}))});
const ids=[ident(id,start,["CLE","LV"]),ident("2026_12_NE_LAC","2026-11-29T21:05:00Z",["NE","LAC"]),
 ident("2026_12_WAS_ARI","2026-11-29T21:25:00Z",["WAS","ARI"])];
t("only exact outdoor games query weather, with immutable pre-board readback",async()=>{
 const box=new Map(),a0={read:async k=>box.get(k),putIfAbsent:async(k,b)=>!box.has(k)&&!!box.set(k,b)};
 let calls=0;
 const r=await m.collect(a0,{schedule:async()=>Buffer.from(CSV),resolve:async()=>ids,clock:()=>obs,provider:async()=>{calls++;return w;}});
 a.equal(calls,1);a.equal(r.outdoorForecasts,1);a.equal(r.indoor,1);a.equal(r.roofUnknown,1);
 a.equal((await m.readPackets(a0,issue)).length,0);a.equal((await m.readPackets(a0,at)).length,1);
 a.equal((await m.collect(a0,{clock:()=>obs})).status,"existing_weather_packet_no_refetch");
 const broken={...a0,read:async k=>k.endsWith("/receipt.json")?a0.read(k):Buffer.from("corrupt")};
 await a.rejects(m.readPackets(broken,at),/digest/);
});
t("weather adjusts exact supported market probabilities without changing the incumbent",()=>{
 const f=m.prepare([data],at,[...hist("passing_yards"),...hist("fg_made")]);
 const x=f({...row,teamMatchupShadow:{scale:1.03}});
 a.ok(x&&x.adjustment<1&&x.combinedProbability);
 a.ok(x.probability.lower>x.probability.higher);
 a.ok(f({...row,market:"fg_made",line:2}).adjustment<x.adjustment);
 a.equal(f({...row,market:"rushing_yards"}),null);a.equal(f({...row,eventId:"different"}),null);
 a.equal(f({...row,startAt:"2026-11-30T01:21:00Z"}),null);
 a.equal(m.prepare([{...data,readbackAt:start}],at,hist("passing_yards"))(row),null);
 const trial={...row,asOf:at,officialFinalAt:"2026-11-30T05:00:00Z",outcome:"lower",
 probability:{higher:.45,tie:.10,lower:.45},baseline:{higher:.45,tie:.10,lower:.45},weatherShadow:x};
 a.equal(evaluate([trial],null).weatherShadow.againstIncumbent.distinctGames,1);
 a.equal(evaluate([{...trial,weatherShadow:{...x,knownThrough:start}}],null).weatherShadow,null);
});

t("weather identity bridge deduplicates exact same-clock receipts and excludes conflicts and later evidence",async()=>{
 const local=ids[0],copy={...local,observedAt:obs},late={...ids[1],observedAt:start};
 const resolver=events=>m.resolveWeatherIdentities({},obs,{bridge:async()=>({events})});
 a.deepEqual(await resolver([local,copy,late]),[copy]);
 a.deepEqual(await resolver([local,{...copy,startAt:"2026-11-30T01:21:00Z"}]),[]);
 a.deepEqual(await resolver([local,{...copy,teams:[{code:"CLE"},{code:"NE"}]}]),[]);
 a.equal(m.select(Buffer.from(CSV),await resolver([local,copy]),obs).length,1);
});

t("venue registry maps the exact 2026 schedule names for Kansas City and Buffalo and never holds an ambiguous pair",async()=>{
 const {venues}=require("../config/nfl-weather-venue-registry-v1.json"),pairs=venues.map(x=>JSON.stringify([x.stadiumId,x.stadiumName]));
 a.equal(new Set(pairs).size,pairs.length);
 const header=CSV.slice(0,CSV.indexOf("\n")+1);
 const cases=[["2026_12_NE_KC","KC","NE","KAN00","GEHA Field at Arrowhead Stadium",39.05,-94.48],["2026_12_NYJ_BUF","BUF","NYJ","BUF00","Highmark Stadium",42.77,-78.79]];
 const run=async(eventId,home,away,stadium,name)=>{
  const box=new Map(),a0={read:async k=>box.get(k),putIfAbsent:async(k,b)=>!box.has(k)&&!!box.set(k,b)},seen=[];
  const r=await m.collect(a0,{schedule:async()=>Buffer.from(header+`2026,REG,${eventId},2026-11-29,20:20,${home},${away},,,outdoors,${stadium},${name},,,,,,,,\n`),
   resolve:async()=>[ident(eventId,start,[home,away])],clock:()=>obs,provider:async(g,venue)=>{seen.push(venue);return {...w,stadiumId:stadium,team:home,opponent:away};}});
  return {r,seen};
 };
 for(const [eventId,home,away,stadium,name,lat,lon] of cases){
  const {r,seen}=await run(eventId,home,away,stadium,name);
  a.equal(r.outdoorForecasts,1);a.equal(r.unmappedVenue,0);
  a.ok(Math.abs(seen[0].lat-lat)<.01&&Math.abs(seen[0].lon-lon)<.01);
 }
 // The pre-2026 Buffalo building is a different location and stays unmapped.
 a.equal((await run("2026_12_NYJ_BUF","BUF","NYJ","BUF00","New Era Field")).r.unmappedVenue,1);
});
t("playoff games get kickoff weather; preseason games do not",()=>{
 const as=type=>m.select(Buffer.from(CSV.replaceAll(",REG,",","+type+",")),ids,obs).length,regular=as("REG");
 a.ok(regular>0);for(const round of ["WC","DIV","CON","SB"])a.equal(as(round),regular);a.equal(as("PRE"),0);
});
