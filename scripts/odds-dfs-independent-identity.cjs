"use strict";
// Independent identity recovery, no Odds API key, no operator calls.
// Later pregame identity corroboration is explicitly separate from original-clock history.
const fs=require("node:fs"),path=require("node:path");
const {sha}=require("./morning-board-identity-join.cjs");
const {ROOT,readDocs}=require("./build-current-prop-nfl-rush-context.cjs");
const {archive}=require("./report-native-workload-matchup.cjs");
const {espnEvents,espnRoster,nhlEvents,nhlRoster}=require("./pickfinder-public-identity.cjs");
const dt=Date.parse,norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const nhl=Object.fromEntries("ANA=Anaheim Ducks|BOS=Boston Bruins|BUF=Buffalo Sabres|CAR=Carolina Hurricanes|CBJ=Columbus Blue Jackets|CGY=Calgary Flames|CHI=Chicago Blackhawks|COL=Colorado Avalanche|DAL=Dallas Stars|DET=Detroit Red Wings|EDM=Edmonton Oilers|FLA=Florida Panthers|LAK=Los Angeles Kings|MIN=Minnesota Wild|MTL=Montreal Canadiens|NJD=New Jersey Devils|NSH=Nashville Predators|NYI=New York Islanders|NYR=New York Rangers|OTT=Ottawa Senators|PHI=Philadelphia Flyers|PIT=Pittsburgh Penguins|SEA=Seattle Kraken|SJS=San Jose Sharks|STL=St Louis Blues|TBL=Tampa Bay Lightning|TOR=Toronto Maple Leafs|UTA=Utah Mammoth|VAN=Vancouver Canucks|VGK=Vegas Golden Knights|WPG=Winnipeg Jets|WSH=Washington Capitals".split("|").map(x=>x.split("=")));
const nfl=Object.fromEntries("ARI=Arizona Cardinals|ATL=Atlanta Falcons|BAL=Baltimore Ravens|BUF=Buffalo Bills|CAR=Carolina Panthers|CHI=Chicago Bears|CIN=Cincinnati Bengals|CLE=Cleveland Browns|DAL=Dallas Cowboys|DEN=Denver Broncos|DET=Detroit Lions|GB=Green Bay Packers|HOU=Houston Texans|IND=Indianapolis Colts|JAX=Jacksonville Jaguars|KC=Kansas City Chiefs|LV=Las Vegas Raiders|LAC=Los Angeles Chargers|LAR=Los Angeles Rams|MIA=Miami Dolphins|MIN=Minnesota Vikings|NE=New England Patriots|NO=New Orleans Saints|NYG=New York Giants|NYJ=New York Jets|PHI=Philadelphia Eagles|PIT=Pittsburgh Steelers|SEA=Seattle Seahawks|SF=San Francisco 49ers|TB=Tampa Bay Buccaneers|TEN=Tennessee Titans|WAS=Washington Commanders".split("|").map(x=>x.split("=")));
const code=(s,x)=>(s==="NFL"?{JAC:"JAX",LA:"LAR",WSH:"WAS",AZ:"ARI"}:s==="NBA"?{NY:"NYK",GS:"GSW",NO:"NOP",SA:"SAS",UTAH:"UTA"}:{})[x]??x;
const clubs=(s,teams)=>teams.map(t=>({code:code(s,t.abbr),homeAway:t.homeAway,aliases:[t.name,t.abbr,(s==="NHL"?nhl:s==="NFL"?nfl:{LAC:"Los Angeles Clippers",LAL:"Los Angeles Lakers"})[code(s,t.abbr)],...(s==="NBA"&&t.abbr==="LAC"?["LA Clippers"]:s==="NBA"&&t.abbr==="LAL"?["LA Lakers"]:[])].filter(Boolean)}));
const close=(a,b)=>Number.isFinite(dt(a))&&Number.isFinite(dt(b))&&Math.abs(dt(a)-dt(b))<=30*60000;
const samePair=(a,b)=>a.home===b.home&&a.away===b.away;
const gamePair=(s,g)=>({home:code(s,g.teams.find(t=>t.homeAway==="home")?.abbr),away:code(s,g.teams.find(t=>t.homeAway==="away")?.abbr)});
function officialNBA(doc){
 return (doc?.leagueSchedule?.gameDates??[]).flatMap(d=>d.games??[]).flatMap(g=>{
  const id=String(g.gameId??"");const start=g.gameDateTimeUTC;
  if(!/^002\d{7}$/.test(id)||g.gameStatus!==1||!Number.isFinite(dt(start)))return [];
  const team=(t,homeAway)=>({abbr:t?.teamTricode,name:[t?.teamCity,t?.teamName].filter(Boolean).join(" "),homeAway});
  const teams=[team(g.homeTeam,"home"),team(g.awayTeam,"away")];
  return teams.every(t=>/^[A-Z]{3}$/.test(t.abbr??""))?[{id:String(Number(id)),startAt:new Date(dt(start)).toISOString(),teams}]:[];
 });
}
function uniqueRoster(rows){const m=new Map();for(const r of rows){if(!r.playerId||!r.name||!r.team)continue;const k=norm(r.name),id=JSON.stringify([String(r.playerId),r.team]);const v=m.get(k)??new Map();v.set(id,{...r,playerId:String(r.playerId)});m.set(k,v);}return [...m.values()].filter(x=>x.size===1).map(x=>[...x.values()][0]);}
function nbaHistoryIndex(root,at){
 const m=new Map();for(const d of archive(root,"NBA"))if(d.source==="nba.com official game box score"&&d.officialFinalClockVerified===true&&dt(d.capturedAt)<=dt(at)&&/^[a-f0-9]{64}$/.test(d.sourceResponseSha256??"")&&String(d.gameId).padStart(10,"0").startsWith("002"))for(const p of d.rows??[])if(p.appeared===true&&p.identityVerified===true&&p.officialGameFinalVerified===true){
  const k=JSON.stringify([norm(p.player),code("NBA",p.team)]),a=m.get(k)??new Map(),g=a.get(String(p.playerId))??new Set();g.add(d.gameId);a.set(String(p.playerId),g);m.set(k,a);
 }return m;
}
async function collect(documents,{root=ROOT,client=fetch,clock=()=>new Date().toISOString()}={}){
 const result={events:[],requests:0,failures:0,sourceProofs:[]},cache=new Map(),MAX=100;
 async function get(url){if(cache.has(url))return cache.get(url);if(result.requests>=MAX)return null;result.requests++;let out=null;try{const r=await client(url,{redirect:"error",signal:AbortSignal.timeout(15000),headers:{accept:"application/json"}});if(!r.ok)throw Error("http");const b=Buffer.from(await r.arrayBuffer());if(b.length>20e6)throw Error("size");out={data:JSON.parse(b),at:clock(),sha256:sha(b),url};result.sourceProofs.push({at:out.at,sha256:out.sha256,url});}catch{result.failures++;}cache.set(url,out);return out;}
 const now=clock(),future=documents.filter(d=>dt(d.event.commence_time)>dt(now)+900000);
 const schedule=await get("https://cdn.nba.com/static/json/staticData/scheduleLeagueV2_1.json");
 const nbaGames=officialNBA(schedule?.data);
 const eastern=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});
 const days=[...new Set(future.flatMap(d=>[new Date(dt(d.event.commence_time)).toISOString().slice(0,10),eastern.format(new Date(dt(d.event.commence_time)))]))];
 const nhlGames=new Map(),espn=new Map();
 for(const day of days){
  if(future.some(d=>d.sport==="NHL")){const q=await get("https://api-web.nhle.com/v1/schedule/"+day);if(q)try{for(const g of nhlEvents(q.data))if(g.status==="pre"&&!g.completed)nhlGames.set(g.eventId,{g,proof:q});}catch{}}
  for(const [s,league] of [["NBA","basketball/nba"],["NFL","football/nfl"]])if(future.some(d=>d.sport===s)){const q=await get("https://site.api.espn.com/apis/site/v2/sports/"+league+"/scoreboard?dates="+day.replace(/-/g,"")+"&limit=100");if(q)try{for(const g of espnEvents(q.data,s.toLowerCase()))if(g.status==="pre"&&!g.completed)espn.set(s+":"+g.eventId,{g,proof:q});}catch{}}
 }
 const year=new Date(dt(now)).getUTCFullYear();let nflDoc=null,nflDigest=null;try{const p=readDocs(root,[year],{allowMissing:true,notAfter:now}).at(-1);nflDoc=p?.doc??null;nflDigest=p?.digest??null;}catch{}
 let nbaIdx=new Map();try{nbaIdx=nbaHistoryIndex(root,now);}catch{result.failures++;}
 const relevant=(s,g)=>future.some(d=>d.sport===s&&close(d.event.commence_time,g.startAt)&&clubs(s,g.teams).some(t=>t.homeAway==="home"&&t.aliases.some(a=>norm(a)===norm(d.event.home_team)))&&clubs(s,g.teams).some(t=>t.homeAway==="away"&&t.aliases.some(a=>norm(a)===norm(d.event.away_team))));
 async function roster(s,g){
  const rows=[],proofs=[];
  for(const t of g.teams){
   const league=s==="NBA"?"basketball/nba":"football/nfl",url=s==="NHL"?"https://api-web.nhle.com/v1/roster/"+t.abbr+"/current":"https://site.api.espn.com/apis/site/v2/sports/"+league+"/teams/"+t.id+"/roster";
   const q=await get(url);if(!q)continue;let rr;try{rr=s==="NHL"?nhlRoster(q.data,t):espnRoster(q.data,t);}catch{continue;}
   proofs.push(q.sha256);
   for(const p of rr){const team=code(s,p.team);let playerId=p.playerId;
    if(s==="NBA"){const ids=nbaIdx.get(JSON.stringify([norm(p.name),team]));if(ids?.size!==1)continue;const [id,games]=[...ids.entries()][0];if(games.size<2)continue;playerId=id;}
    if(s==="NFL"){const rs=(nflDoc?.rosters??[]).filter(x=>String(x.espnId)===String(p.playerId)&&code(s,x.team)===team&&norm(x.name)===norm(p.name)&&/^00-\d{7}$/.test(x.gsisId??""));const ids=new Set(rs.map(x=>x.gsisId));if(ids.size!==1)continue;playerId=[...ids][0];}
    rows.push({playerId:String(playerId),name:p.name,team,position:p.position??null});
   }
  }
  return {rows:uniqueRoster(rows),proofs};
 }
 for(const {g,proof} of nhlGames.values())if(relevant("NHL",g)){
  const r=await roster("NHL",g),at=clock();if(r.rows.length&&dt(at)<dt(g.startAt)-900000)result.events.push({sport:"NHL",eventId:g.eventId,startAt:g.startAt,observedAt:at,teams:clubs("NHL",g.teams),roster:r.rows,identityProofs:[proof.sha256,...r.proofs]});
 }
 for(const [k,{g,proof}] of espn){
  const s=k.split(":")[0];if(!relevant(s,g))continue;const pair=gamePair(s,g);let id,extra=[];
  if(s==="NBA"){const candidates=nbaGames.filter(x=>samePair(gamePair(s,x),pair)&&close(x.startAt,g.startAt));if(candidates.length!==1)continue;id=candidates[0].id;extra=[schedule.sha256];}
  else{const candidates=(nflDoc?.games??[]).filter(x=>x.completedScoreObserved===false&&samePair({home:code(s,x.home),away:code(s,x.away)},pair)&&close(x.startAt,g.startAt)&&String(x.espnEventId)===g.eventId);if(candidates.length!==1)continue;id=candidates[0].gameId;extra=nflDigest?[nflDigest]:[];}
  const r=await roster(s,g),at=clock();if(r.rows.length&&dt(at)<dt(g.startAt)-900000)result.events.push({sport:s,eventId:String(id),startAt:g.startAt,observedAt:at,teams:clubs(s,g.teams),roster:r.rows,identityProofs:[proof.sha256,...extra,...r.proofs]});
 }
 return result;
}
module.exports={collect,officialNBA,clubs,close,uniqueRoster};
