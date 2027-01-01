"use strict";
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {kickoff}=require("./collect-nfl-nws-weather.cjs");
const {collect:forecast}=require("../src/nfl-nws-pregame-weather-v1.cjs");
const {parseCsv}=require("../src/nhl-approved-source-adapters.cjs");
const {scaleMass}=require("../src/morning-prop-market-history.cjs");
const registry=require("../config/nfl-weather-venue-registry-v1.json");
const exec=require("node:util").promisify(require("node:child_process").execFile);
const REV="verified_nfl_kickoff_weather_shadow_v1",now=()=>new Date().toISOString(),dt=Date.parse,
 H=3600000,D=24*H,MIN=60000;
const URL="https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv";
const opts={encoding:"buffer",maxBuffer:4500000};
const json=b=>JSON.parse(b.toString()),serialize=x=>Buffer.from(JSON.stringify(x)+"\n");
const digest=x=>/^[a-f0-9]{64}$/.test(x??""),key=at=>"morning/nfl-kickoff-weather-paper-v1/"+at.slice(0,10);
const aliases={JAC:"JAX",LA:"LAR",WSH:"WAS",AZ:"ARI"},team=t=>aliases[t]??t;
const gameId=x=>/^20\d{2}_\d{2}_[A-Z]{2,4}_[A-Z]{2,4}$/.test(x??"");
const matchup=(a,b)=>JSON.stringify([team(a),team(b)].sort());
const bounds=(x,a,b)=>Math.max(a,Math.min(x,b));
function select(bytes,identities,at){
 const {headers,rows}=parseCsv(bytes.toString());
 const names=["season","game_type","game_id","gameday","gametime","home_team","away_team","home_score","away_score","roof","stadium_id","stadium"];
 if(!names.every(n=>headers.includes(n))||new Set(headers).size!==headers.length)throw Error("weather_schedule_schema");
 const candidates=new Map();
 for(const line of rows){
  const g=Object.fromEntries(names.map(n=>[n,line[headers.indexOf(n)]]));
  if(!["REG","WC","DIV","CON","SB"].includes(g.game_type)||!gameId(g.game_id)||g.game_id.slice(0,4)!==g.season||g.home_score!==""||g.away_score!=="")continue;
  const start=kickoff(g),delta=dt(start)-dt(at);
  if(!(delta>15*MIN&&delta<=72*H))continue;
  const m=identities.filter(e=>e.sport==="NFL"&&e.eventId===g.game_id&&dt(e.observedAt)<=dt(at)&&dt(e.startAt)===dt(start)&&
   e.teams?.length===2&&matchup(...e.teams.map(t=>t.code))===matchup(g.home_team,g.away_team));
  if(m.length!==1)continue;
  if(candidates.has(g.game_id)){candidates.set(g.game_id,null);continue;}
  candidates.set(g.game_id,{gameId:g.game_id,eventStartsAt:start,team:team(g.home_team),opponent:team(g.away_team),roof:g.roof,
   stadiumId:g.stadium_id,stadiumName:g.stadium});
 }
 return [...candidates.values()].filter(Boolean).sort((a,b)=>dt(a.eventStartsAt)-dt(b.eventStartsAt));
}
const finite=Number.isFinite;
function valid(w){
 const start=dt(w.eventStartsAt),issue=dt(w.issuedAt),at=dt(w.observedAt);
 return w.roofExposure==="outdoor"&&w.isForecast===true&&w.venueVerified===true&&digest(w.forecastDigest)&&
  [start,issue,at].every(finite)&&issue<=at&&at-issue<=24*H&&at<start-15*MIN&&
  dt(w.hourStart)<=start&&start<dt(w.hourEnd)&&[w.windMinMph,w.windMaxMph].every(x=>finite(x)&&x>=0&&x<=120)&&w.windMinMph<=w.windMaxMph&&
  (w.temperatureF===null||finite(w.temperatureF)&&w.temperatureF>=-80&&w.temperatureF<=150)&&
  (w.precipitationProbabilityPct===null||finite(w.precipitationProbabilityPct)&&w.precipitationProbabilityPct>=0&&w.precipitationProbabilityPct<=100)&&
  [null,"rain","wintry"].includes(w.precipitationType);
}
async function curl(url,headers=[]){
 return (await exec("curl",["-fsS","--max-time","18","--max-filesize","4400000",...headers.flatMap(h=>["-H",h]),url],opts)).stdout;
}
async function nwsFetch(url,{headers}){
 const u=new globalThis.URL(url);
 if(u.protocol!=="https:"||u.hostname!=="api.weather.gov"||!/^\/(points\/[-\d.,]+|gridpoints\/[A-Z]{3}\/\d+,\d+\/forecast\/hourly)$/.test(u.pathname))throw Error("invalid_nws_endpoint");
 const b=await curl(u.href,Object.entries(headers).map(([k,v])=>k+": "+v));
 return {ok:true,json:async()=>json(b)};
}
// Local and restricted verified identity packets can overlap. Collapse identical event scopes,
 // but withhold conflicting kickoff/team evidence rather than picking one source silently.
async function resolveWeatherIdentities(a,at,{bridge=require("./current-independent-identity.cjs").asOfIdentity}={}){
 const {events}=await bridge(a,at),by=new Map(),bad=new Set();
 for(const e of events??[]){
  if(e.sport!=="NFL"||!gameId(e.eventId)||!Number.isFinite(dt(e.startAt))||
    !(dt(e.observedAt)<=dt(at))||e.teams?.length!==2||!e.teams.every(t=>typeof t.code==="string"&&t.code)||
    team(e.teams[0].code)===team(e.teams[1].code))continue;
  const scope=JSON.stringify([dt(e.startAt),matchup(...e.teams.map(t=>t.code))]),old=by.get(e.eventId);
  if(old&&old.scope!==scope){bad.add(e.eventId);continue;}
  if(!old||dt(e.observedAt)>dt(old.event.observedAt))by.set(e.eventId,{scope,event:e});
 }
 return [...by].filter(([id])=>!bad.has(id)).map(([,v])=>v.event);
}
async function collect(a,{clock=now,resolve=t=>resolveWeatherIdentities(a,t),schedule=()=>curl(URL),provider=(g,v)=>forecast(g,v,{
 fetchFn:nwsFetch,userAgent:"NHL-NFL-Research/1.0 (https://github.com/Thedarkwillow/nhl-betting-platform1)"})}={}){
 const t=clock(),base=key(t),rkey=base+"/receipt.json";
 if(await a.read(rkey,{missingOk:true}))return {status:"existing_weather_packet_no_refetch"};
 const raw=await schedule(),games=select(raw,await resolve(t),t);
 if(!games.length)return {status:"no_independently_matched_upcoming_nfl_games",games:0};
 const result={games:games.length,verifiedOutdoor:0,indoor:0,roofUnknown:0,unmappedVenue:0,forecastUnavailable:0,
  outdoorForecasts:0,freeWeatherLookups:0},rows=[];
 const batch=async g=>{
  if(g.roof==="dome"){result.indoor++;return;}
  if(g.roof!=="outdoors"){result.roofUnknown++;return;}
  result.verifiedOutdoor++;
  const v=registry.venues.filter(a=>a.verified===true&&a.nwsGeographicCoverage!==false&&a.stadiumId===g.stadiumId&&a.stadiumName===g.stadiumName);
  if(v.length!==1){result.unmappedVenue++;return;}
  result.freeWeatherLookups++;
  try{
   const w=await provider(g,v[0]);if(!w||!valid(w)||w.eventStartsAt!==g.eventStartsAt||w.stadiumId!==g.stadiumId||w.team!==g.team||w.opponent!==g.opponent){result.forecastUnavailable++;return;}
   rows.push({...w,gameId:g.gameId});result.outdoorForecasts++;
  }catch{result.forecastUnavailable++;}
 };
 for(let i=0;i<games.length;i+=3)await Promise.all(games.slice(i,i+3).map(batch));
 if(!rows.length)return {status:result.verifiedOutdoor?"outdoor_forecast_unverified":"no_confirmed_outdoor_games",...result};
 rows.sort((a,b)=>a.gameId.localeCompare(b.gameId));
 const observedAt=clock();
 if(key(observedAt)!==base||rows.some(w=>dt(w.observedAt)>dt(observedAt)))throw Error("invalid_weather_clock");
 const packet=serialize({kind:"restricted_nfl_kickoff_weather_v1",observedAt,scheduleDigest:sha(raw),rows});
 const hash=sha(packet);await immutable(a,base+"/"+hash+".json",packet);
 const readbackAt=clock();if(!(dt(readbackAt)>=dt(observedAt)))throw Error("invalid_weather_readback_clock");
 await immutable(a,rkey,serialize({kind:"nfl_kickoff_weather_receipt_v1",readbackAt,hash}));
 return {status:"weather_packet_readback_verified",sha256:hash,readbackAt,...result};
}
async function readPackets(a,at){
 const out=[];
 for(let i=0;i<=1;i++){
  const day=new Date(dt(at)-i*D).toISOString(),base=key(day);
  const b=await a.read(base+"/receipt.json",{missingOk:true});if(!b)continue;
  const r=json(b);if(r.kind!=="nfl_kickoff_weather_receipt_v1"||!digest(r.hash)||!finite(dt(r.readbackAt)))throw Error("invalid_weather_receipt");
  if(dt(r.readbackAt)>dt(at))continue;
  const raw=await a.read(base+"/"+r.hash+".json");if(!raw||sha(raw)!==r.hash)throw Error("weather_digest_mismatch");
  const p=json(raw);if(p.kind!=="restricted_nfl_kickoff_weather_v1"||!digest(p.scheduleDigest)||key(p.observedAt)!==base||
   !(dt(p.observedAt)<=dt(r.readbackAt))||!Array.isArray(p.rows)||p.rows.length>32||
   new Set(p.rows.map(w=>w.gameId)).size!==p.rows.length||p.rows.some(w=>!gameId(w.gameId)||!valid(w)||!(dt(w.observedAt)<=dt(p.observedAt))))
    throw Error("invalid_weather_packet");
  out.push({...p,hash:r.hash,readbackAt:r.readbackAt});
 }
 return out;
}
const markets=new Set(["passing_yards","passing_completions","receiving_yards","receptions","fg_made","kicking_points"]);
function factor(w,market){
 const kick=market==="fg_made"||market==="kicking_points";
 const wind=bounds(((w.windMinMph+w.windMaxMph)/2-12)/18,0,1);
 const precip=w.precipitationType&&w.precipitationProbabilityPct!==null?
  bounds((w.precipitationProbabilityPct-40)/60,0,1)*(w.precipitationType==="wintry"?1:.7):0;
 const cold=kick&&w.temperatureF!==null?bounds((25-w.temperatureF)/25,0,1):0;
 return bounds(1-(kick?.10:.075)*wind-(kick?.03:.04)*precip-(kick?.025:0)*cold,kick?.85:.88,1);
}
function prepare(packets,at,history){
 const t=dt(at),hist=new Map();
 for(const h of history){
  if(h.sport!=="NFL"||h.officialFinal!==true||!markets.has(h.market)||!Number.isSafeInteger(h.value)||!(dt(h.startAt)<dt(h.availableAt)&&dt(h.availableAt)<=t))continue;
  const k=h.playerId+"|"+h.market,p=hist.get(k)??new Map(),old=p.get(h.eventId);
  if(!p.has(h.eventId))p.set(h.eventId,h);else if(!old||old.value!==h.value||old.startAt!==h.startAt)p.set(h.eventId,null);
  hist.set(k,p);
 }
 return o=>{
  if(o.sport!=="NFL"||o.period!=="full_game"||!markets.has(o.market)||!finite(o.line)||!(dt(o.startAt)>t+15*MIN))return null;
  const rows=packets.flatMap(p=>digest(p.hash)&&dt(p.readbackAt)<=t?p.rows.filter(w=>valid(w)&&w.gameId===o.eventId&&
   matchup(w.team,w.opponent)===matchup(o.team,o.opponent)&&dt(w.eventStartsAt)===dt(o.startAt)&&
   dt(w.issuedAt)<=dt(w.observedAt)&&dt(w.observedAt)<=dt(p.readbackAt)&&t-dt(w.issuedAt)<=24*H)
   .map(w=>({w,p})):[]).sort((a,b)=>dt(b.w.issuedAt)-dt(a.w.issuedAt)||dt(b.w.observedAt)-dt(a.w.observedAt));
  if(!rows.length)return null;
  const {w,p}=rows[0],adj=factor(w,o.market);
  const past=[...(hist.get(o.playerId+"|"+o.market)?.values()??[])].filter(r=>r&&r.eventId!==o.eventId)
    .sort((a,b)=>dt(b.startAt)-dt(a.startAt)).slice(0,20);
  if(past.length<7)return null;
  const existing=o.teamMatchupShadow?.scale, combined=finite(existing)&&adj<1?
   scaleMass(past,o.line,bounds(existing*adj,.78,1.13)):null;
  return {revision:REV,knownThrough:p.readbackAt,packet:p.hash,researchOnly:true,approved:false,adjustment:adj,modelGames:past.length,
   windMph:[w.windMinMph,w.windMaxMph],temperatureF:w.temperatureF,precipitationProbabilityPct:w.precipitationProbabilityPct,
   precipitationType:w.precipitationType,issuedAt:w.issuedAt,probability:scaleMass(past,o.line,adj),combinedProbability:combined};
 };
}
if(require.main===module)(async()=>{
 const r=await collect(archiveFrom(process.env));console.log(JSON.stringify({...r,paidRequests:0,rawRowsPublished:0}));
 if(r.status==="outdoor_forecast_unverified")process.exitCode=1;
})().catch(()=>{console.error("NFL weather pregame intake unavailable");process.exitCode=1;});
module.exports={REV,select,valid,collect,readPackets,prepare,factor,resolveWeatherIdentities};
