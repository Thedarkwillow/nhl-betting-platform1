"use strict";
// Free facts about a game for V5's game conditions (counts only in the log, restricted storage):
//  ESPN scoreboard   spread, total and roof for upcoming NBA, NHL and NFL games
//  ESPN game summary spread, total and officials of finished NBA and NHL games, one document per finished day
//  nflverse games    spread, total, roof, temperature, wind and referee of NFL games (CC BY 4.0)
//  official.nba.com  today's referee assignments, posted at about 6 AM Pacific
//  NWS               kickoff wind and temperature, read from the archive the weather job already keeps
// ESPN is the source the injury checks already use. Every document carries the clock at which it was read.
const {dayClock}=require("./public-morning-readiness.cjs"),{canonicalTeam}=require("../src/team-identity-registry.cjs");
const dt=Date.parse,finite=Number.isFinite,DAY=86400000,BASE="morning/v5-game-facts/v1",bytes=x=>Buffer.from(JSON.stringify(x)+"\n");
const PATH={NBA:"basketball/nba",NHL:"hockey/nhl",NFL:"football/nfl"},API="https://site.api.espn.com/apis/site/v2/sports/";
const NFLVERSE="https://github.com/nflverse/nflverse-data/releases/download/schedules/games.csv",NBA_REFS="https://official.nba.com/referee-assignments/";
const eastern=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
const easternClock=new Intl.DateTimeFormat("en-GB",{timeZone:"America/New_York",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
// nflverse lists local Eastern time. Reject missing/invalid or ambiguous times instead of guessing a kickoff.
function easternStart(date,time){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date??"")||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time??""))return null;
 const matches=["-04:00","-05:00"].map(offset=>dt(date+"T"+time+":00"+offset)).filter(t=>finite(t)&&eastern(t)===date&&easternClock.format(new Date(t))===time);
 return matches.length===1?matches[0]:null;
}
const compact=d=>d.replace(/-/g,""),slateKey=(sport,d)=>BASE+"/slates/"+sport+"/"+compact(d)+".json",runKey=(date,i)=>BASE+"/runs/"+date+"/"+i+".json";
const num=x=>typeof x==="number"&&finite(x)?x:null;
// ESPN's spread is the home team's. The favorite flags must agree with its sign, otherwise it is not used.
function odds(o){
 if(!o)return {homeSpread:null,total:null};
 const s=num(o.spread),home=o.homeTeamOdds?.favorite,away=o.awayTeamOdds?.favorite,total=num(o.overUnder);
 const ok=s!==null&&(s===0||!(home===true&&away===true)&&!(s<0?home===false:away===false));
 return {homeSpread:ok?s:null,total:total>0?total:null};
}
function gameOf(sport,event){
 const c=event?.competitions?.[0],h=c?.competitors?.find(x=>x.homeAway==="home")?.team?.abbreviation,a=c?.competitors?.find(x=>x.homeAway==="away")?.team?.abbreviation;
 const home=canonicalTeam(sport,h),away=canonicalTeam(sport,a),start=dt(event?.date);
 return home&&away&&finite(start)?{sport,home,away,start,indoor:typeof c.venue?.indoor==="boolean"?c.venue.indoor:null}:null;
}
function fromSummary(sport,event,s){
 const g=gameOf(sport,event);if(!g)return null;
 const officials=(s?.gameInfo?.officials??[]).filter(o=>!/linesman/i.test(o.position?.name??"")).map(o=>String(o.fullName??"").trim()).filter(Boolean);
 return {...g,...odds(s?.pickcenter?.[0]),officials:[...new Set(officials)]};
}
function csvRows(text){
 const out=[];let row=[],cell="",q=false;
 for(let i=0;i<text.length;i++){const c=text[i];
  if(q){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else q=false;}else cell+=c;}
  else if(c==='"')q=true;else if(c===","){row.push(cell);cell="";}else if(c==="\n"){row.push(cell.replace(/\r$/,""));out.push(row);row=[];cell="";}else cell+=c;}
 if(cell||row.length){row.push(cell);out.push(row);}return out;
}
// nflverse: spread_line is positive when the home team is favored; an indoor game has no wind.
function nflverse(text,seasons){
 const [head,...rows]=csvRows(text),at=k=>{const i=head.indexOf(k);if(i<0)throw Error("nflverse_columns");return i;};
 const I=Object.fromEntries(["season","gameday","gametime","home_team","away_team","spread_line","total_line","roof","temp","wind","referee"].map(k=>[k,at(k)])),n=x=>x===""||x==="NA"||x==null?null:num(Number(x)),out=[];
 for(const r of rows){if(!seasons.includes(r[I.season]))continue;
  const home=canonicalTeam("NFL",r[I.home_team]),away=canonicalTeam("NFL",r[I.away_team]),start=easternStart(r[I.gameday],r[I.gametime]);if(!home||!away||home===away||!finite(start))continue;
  const spread=n(r[I.spread_line]),indoor=["dome","closed"].includes(r[I.roof]);
  out.push({sport:"NFL",home,away,start,homeSpread:spread===null?null:-spread||0,total:n(r[I.total_line]),indoor:indoor?true:["outdoors","open"].includes(r[I.roof])?false:null,temperature:indoor?null:n(r[I.temp]),wind:indoor?null:n(r[I.wind]),officials:r[I.referee]&&r[I.referee]!=="NA"?[r[I.referee]]:[]});}
 return out;
}
// Today's NBA crews: rows of "Away @ Home" and three officials written as "Name (#12)". The alternate does not work the game.
function nbaCrews(html,games){
 const day=String(html).split(/<!--\s*G League/i)[0],out=[],text=x=>x.replace(/<[^>]+>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/&amp;/g,"&").replace(/\s+/g," ").trim(),posted=/<div class="entry-meta">\s*([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(day)?.[1];
 if(!posted)return out;
 const date=eastern(dt(posted+" 12:00 EST")),low=x=>x.toLowerCase();
 for(const tr of day.match(/<tr[\s\S]*?<\/tr>/gi)??[]){
  const td=[...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>text(m[1])),m=/^(.+?)\s*@\s*(.+)$/.exec(td[0]??"");if(!m||td.length<4)continue;
  const g=games.filter(x=>eastern(x.start)===date&&low(x.homeName).includes(low(m[2]))&&low(x.awayName).includes(low(m[1])));
  const crew=td.slice(1,4).map(x=>x.replace(/\s*\(#?\d+\)\s*$/,"").trim()).filter(Boolean);
  if(g.length===1&&crew.length)out.push({sport:"NBA",home:g[0].home,away:g[0].away,start:g[0].start,officials:crew});
 }
 return out;
}
const client=(fetcher,delayMs)=>{let n=0;return {count:()=>n,async get(url,json=true){if(n++&&delayMs)await new Promise(r=>setTimeout(r,delayMs));
 const r=await fetcher(url,{headers:{accept:json?"application/json":"*/*"},signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error("http_"+r.status);return json?r.json():r.text();}};};
const board=(c,sport,d)=>c.get(API+PATH[sport]+"/scoreboard?dates="+compact(d)+"&limit=100");
const protect=()=>require("./challenger-pregame-snapshot.cjs").protectedWindow,immutable=(...x)=>require("./morning-board-identity-join.cjs").immutable(...x);
// Upcoming games: a few requests, safe to run just before a capture.
async function upcoming(a,{now=Date.now,fetcher=fetch,protectedWindow=protect(),delayMs=150}={}){
 const t=now(),out={kind:"v5_game_facts_upcoming_v1",facts:0,withSpread:0,withTotal:0,withOfficials:0,failures:{}};
 if(protectedWindow(t))return {...out,status:"protected_window"};
 const c=client(fetcher,delayMs),facts=[],nba=[],fail=(k,e)=>{out.failures[k]=/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unavailable";return out.failures[k];};
 outer: for(const [sport,days] of [["NBA",2],["NHL",2],["NFL",7]])for(let i=0;i<days;i++)try{
  if(protectedWindow(now()))return {...out,status:"protected_window",requests:c.count()};
  for(const e of (await board(c,sport,eastern(t+i*DAY))).events??[]){const g=gameOf(sport,e);if(!g||!(g.start>t))continue;
   facts.push({...g,...odds(e.competitions[0].odds?.[0])});if(sport==="NBA"){const n=s=>e.competitions[0].competitors.find(x=>x.homeAway===s).team.displayName??"";nba.push({...g,homeName:n("home"),awayName:n("away")});}}
 }catch(e){const reason=fail(sport+"_"+i,e);if(["http_401","http_402","http_403","http_429"].includes(reason)){out.stoppedBy=reason;break outer;}}
 if(nba.length&&!protectedWindow(now()))try{facts.push(...nbaCrews(await c.get(NBA_REFS,false),nba));}catch(e){fail("NBA_officials",e);}
 const observedAt=new Date(now()).toISOString();if(protectedWindow(dt(observedAt)))return {...out,status:"protected_window"};
 if(facts.length)await append(a,{kind:"restricted_v5_game_facts_v1",observedAt,facts});
 return {...out,status:facts.length?"archived":"no_facts",requests:c.count(),facts:facts.length,withSpread:facts.filter(f=>finite(f.homeSpread)).length,withTotal:facts.filter(f=>finite(f.total)).length,withOfficials:facts.filter(f=>f.officials?.length).length};
}
async function append(a,doc){const {date}=dayClock(dt(doc.observedAt)),b=bytes(doc);for(let i=0;i<200;i++)if(await a.putIfAbsent(runKey(date,i),b)){const got=await a.read(runKey(date,i));if(!got||!b.equals(got))throw Error("readback_mismatch");return i;}throw Error("run_slots");}
// Finished days, newest first. A day is stored once, only when every game on it is final and every summary was read.
async function historyRun(a,{now=Date.now,fetcher=fetch,protectedWindow=protect(),delayMs=400,days=80,maxRequests=1400}={}){
 const t=now(),out={kind:"v5_game_facts_history_v1",days:0,already:0,games:0,withSpread:0,withOfficials:0,nfl:0,failures:{},stoppedBy:null},c=client(fetcher,delayMs),stop=()=>protectedWindow(now())?"protected_window":c.count()>=maxRequests?"request_limit":null;
 const fail=e=>{const k=/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unavailable";out.failures[k]=(out.failures[k]??0)+1;return ["http_401","http_403","http_429"].includes(k)?k:null;};
 if(protectedWindow(t))return {...out,stoppedBy:"protected_window"};
 try{const y=Number(eastern(t).slice(0,4)),m=Number(eastern(t).slice(5,7)),season=m>=8?y:y-1,facts=nflverse(await c.get(NFLVERSE,false),[String(season-1),String(season)]);out.nfl=facts.length;
  if(facts.length)await append(a,{kind:"restricted_v5_game_facts_v1",observedAt:new Date(now()).toISOString(),facts});}catch(e){fail(e);}
 for(let i=1;i<=days&&!out.stoppedBy;i++)for(const sport of ["NBA","NHL"]){
  out.stoppedBy=stop();if(out.stoppedBy)break;const d=eastern(t-i*DAY),k=slateKey(sport,d);
  if(await a.read(k,{missingOk:true})){out.already++;continue;}
  try{const events=(await board(c,sport,d)).events??[],facts=[];
   if(events.some(e=>!["STATUS_FINAL","STATUS_POSTPONED","STATUS_CANCELED"].includes(e.status?.type?.name)))continue;
   for(const e of events){if(e.status.type.name!=="STATUS_FINAL"||e.season?.type!==2)continue;out.stoppedBy=stop();if(out.stoppedBy)break;const f=fromSummary(sport,e,await c.get(API+PATH[sport]+"/summary?event="+e.id));if(!f)throw Error("game_identity_unverified");facts.push(f);}
   if(out.stoppedBy)break;
   if(protectedWindow(now())){out.stoppedBy="protected_window";break;}
   await immutable(a,k,bytes({kind:"restricted_v5_game_facts_v1",observedAt:new Date(now()).toISOString(),facts}));out.days++;out.games+=facts.length;out.withSpread+=facts.filter(f=>finite(f.homeSpread)).length;out.withOfficials+=facts.filter(f=>f.officials.length).length;
  }catch(e){const s=fail(e);if(s){out.stoppedBy=s;break;}}
 }
 return {...out,requests:c.count()};
}
// Every fact known at the clock, for src/v5-game-conditions.cjs.
async function load(a,at,{days=80,weather=require("./morning-nfl-weather-paper.cjs").readPackets}={}){
 const t=dt(at),facts=[],counts={documents:0,unreadable:0,facts:0,weather:0};
 const add=b=>{if(!b)return false;let d;try{d=JSON.parse(b);}catch{counts.unreadable++;return true;}
  if(d.kind!=="restricted_v5_game_facts_v1"||!Array.isArray(d.facts)){counts.unreadable++;return true;}
  const knownAt=dt(d.observedAt);if(!(knownAt<=t))return true;counts.documents++;for(const f of d.facts)facts.push({...f,knownAt});return true;};
 const keys=[];for(let i=0;i<=days;i++)for(const s of ["NBA","NHL"])keys.push(slateKey(s,eastern(t-i*DAY)));
 for(let i=0;i<keys.length;i+=16)for(const b of await Promise.all(keys.slice(i,i+16).map(k=>a.read(k,{missingOk:true}).catch(()=>{counts.unreadable++;return null;}))))add(b);
 for(const d of [dayClock(t).date,dayClock(t-DAY).date])for(let i=0;i<200;i++)if(!add(await a.read(runKey(d,i),{missingOk:true}).catch(()=>null)))break;
 // The forecast lists each game under both teams; only the actual home team's entry is ever looked up.
 try{for(const p of await weather(a,at))for(const w of p.rows){const wind=(w.windMinMph+w.windMaxMph)/2,home=canonicalTeam("NFL",w.team),away=canonicalTeam("NFL",w.opponent);if(!home||!away||home===away||!finite(wind)||!(dt(p.readbackAt)<=t))continue;counts.weather++;
  for(const [h,o] of [[home,away],[away,home]])facts.push({sport:"NFL",home:h,away:o,start:dt(w.eventStartsAt),knownAt:dt(p.readbackAt),wind,temperature:num(w.temperatureF)});}}catch{counts.weatherUnavailable=true;}
 counts.facts=facts.length;return {facts,counts};
}
module.exports={odds,gameOf,fromSummary,nflverse,nbaCrews,upcoming,historyRun,load,slateKey,runKey};
if(require.main===module)(async()=>{const a=require("./morning-board-identity-join.cjs").archiveFrom(process.env),mode=process.argv[2];
 console.log(JSON.stringify(mode==="history"?await historyRun(a):await upcoming(a)));
})().catch(e=>{console.error("V5 game facts stopped safely:",/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unclassified");process.exitCode=1;});

