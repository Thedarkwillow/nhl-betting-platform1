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
const code=(s,x)=>(s==="NFL"?{JAC:"JAX",LA:"LAR",WSH:"WAS",AZ:"ARI"}:s==="NBA"?{NY:"NYK",GS:"GSW",NO:"NOP",SA:"SAS",UTAH:"UTA",WSH:"WAS",PHO:"PHX",BRK:"BKN"}:{})[x]??x;
const clubs=(s,teams)=>teams.map(t=>({code:code(s,t.abbr),homeAway:t.homeAway,aliases:[t.name,t.abbr,(s==="NHL"?nhl:s==="NFL"?nfl:{LAC:"Los Angeles Clippers",LAL:"Los Angeles Lakers"})[code(s,t.abbr)],...(s==="NBA"&&t.abbr==="LAC"?["LA Clippers"]:s==="NBA"&&t.abbr==="LAL"?["LA Lakers"]:[])].filter(Boolean)}));
const close=(a,b)=>Number.isFinite(dt(a))&&Number.isFinite(dt(b))&&Math.abs(dt(a)-dt(b))<=30*60000;
const samePair=(a,b)=>a.home===b.home&&a.away===b.away;
const gamePair=(s,g)=>({home:code(s,g.teams.find(t=>t.homeAway==="home")?.abbr),away:code(s,g.teams.find(t=>t.homeAway==="away")?.abbr)});
function officialNBA(doc){
 return (doc?.leagueSchedule?.gameDates??[]).flatMap(d=>d.games??[]).flatMap(g=>{
  const id=String(g.gameId??"");const start=g.gameDateTimeUTC;
  if(!/^00[26]\d{7}$/.test(id)||g.gameStatus!==1||!Number.isFinite(dt(start)))return [];
  const team=(t,homeAway)=>({abbr:t?.teamTricode,name:[t?.teamCity,t?.teamName].filter(Boolean).join(" "),homeAway});
  const teams=[team(g.homeTeam,"home"),team(g.awayTeam,"away")];
  return teams.every(t=>/^[A-Z]{3}$/.test(t.abbr??""))?[{id:String(Number(id)),startAt:new Date(dt(start)).toISOString(),teams}]:[];
 });
}
function uniqueRoster(rows){const m=new Map();for(const r of rows){if(!r.playerId||!r.name||!r.team)continue;const k=norm(r.name),id=JSON.stringify([String(r.playerId),r.team]);const v=m.get(k)??new Map();const old=v.get(id),p=typeof r.position==="string"&&r.position.trim()?r.position:null;const position=old?.positionConflict||old?.position&&p&&old.position!==p?null:old?.position??p;
 // Jersey (when a source lists one): same rule as position, so two disagreeing listings leave it unknown.
 const j=typeof r.jersey==="string"&&r.jersey?r.jersey:null,jerseyConflict=!!(old?.jerseyConflict||old?.jersey&&j&&old.jersey!==j),jersey=jerseyConflict?null:old?.jersey??j;
 v.set(id,{...r,playerId:String(r.playerId),position,positionConflict:!!(old?.positionConflict||old?.position&&p&&old.position!==p),...(jersey!==null||jerseyConflict||"jersey" in r?{jersey,jerseyConflict}:{})});m.set(k,v);}return [...m.values()].filter(x=>x.size===1).map(x=>{const {positionConflict,jerseyConflict,...row}=[...x.values()][0];return row;});}
function nbaHistoryIndex(root,at){
 const m=new Map();for(const d of archive(root,"NBA"))if(d.source==="nba.com official game box score"&&d.officialFinalClockVerified===true&&dt(d.capturedAt)<=dt(at)&&/^[a-f0-9]{64}$/.test(d.sourceResponseSha256??"")&&String(d.gameId).padStart(10,"0").startsWith("002"))for(const p of d.rows??[])if(p.appeared===true&&p.identityVerified===true&&p.officialGameFinalVerified===true){
  const k=JSON.stringify([norm(p.player),code("NBA",p.team)]),a=m.get(k)??new Map(),g=a.get(String(p.playerId))??new Set();g.add(d.gameId);a.set(String(p.playerId),g);m.set(k,a);
 }return m;
}
async function collect(documents,{root=ROOT,client=fetch,clock=()=>new Date().toISOString(),discover=false}={}){
 const result={events:[],requests:0,failures:0,sourceProofs:[],failureKinds:{},byStage:{}},cache=new Map(),MAX=160,denied=new Set();
 const tally=(key)=>result.byStage[key]=(result.byStage[key]??0)+1;
 async function get(url){if(cache.has(url))return cache.get(url);const host=new URL(url).hostname;if(result.requests>=MAX||denied.has(host))return null;result.requests++;let out=null;try{const r=await client(url,{redirect:"error",signal:AbortSignal.timeout(15000),headers:{accept:"application/json"}});if(!r.ok){if([401,403,429].includes(r.status))denied.add(host);throw Error("http_"+r.status);}const b=Buffer.from(await r.arrayBuffer());if(b.length>20e6)throw Error("size");out={data:JSON.parse(b),at:clock(),sha256:sha(b),url};result.sourceProofs.push({at:out.at,sha256:out.sha256,url});}catch(e){result.failures++;const k=host+":"+(/^http_\d+$/.test(e.message)?e.message:e.name==="TimeoutError"?"timeout":"transport_or_schema");result.failureKinds[k]=(result.failureKinds[k]??0)+1;}cache.set(url,out);return out;}
 const now=clock(),future=documents.filter(d=>dt(d.event.commence_time)>dt(now)+900000),enabled=s=>discover||future.some(d=>d.sport===s);
 const schedule=enabled("NBA")?await get("https://cdn.nba.com/static/json/staticData/scheduleLeagueV2.json"):null;
 const nbaGames=officialNBA(schedule?.data).map(g=>({...g,proof:schedule.sha256}));
 const eastern=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});
 const days=discover?[...new Set(Array.from({length:8},(_,i)=>eastern.format(new Date(dt(now)+i*86400000))))]:[...new Set(future.flatMap(d=>[new Date(dt(d.event.commence_time)).toISOString().slice(0,10),eastern.format(new Date(dt(d.event.commence_time)))]))];
 const nhlGames=new Map(),espn=new Map();
 // Reuse only digest-verified independent official NHL native-fact packets. Their historic directory name is not source authority.
 const nhlArchived=[];const dir=path.join(root,"research/pickfinder-public-identity-v1/native-facts");
 try{for(const file of fs.readdirSync(dir)){if(!/^[a-f0-9]{64}\.json$/.test(file))continue;const bytes=fs.readFileSync(path.join(dir,file));if(sha(bytes)!==file.slice(0,64))continue;const d=JSON.parse(bytes);if(d.kind!=="independent_public_sport_identity_facts_v1"||d.source!=="nhl:official"||d.sport!=="nhl"||!(dt(d.observedAt)<=dt(now)&&dt(now)-dt(d.observedAt)<=7*86400000))continue;for(const g of d.events??[])if(g.namespace==="nhl:official"&&g.status==="pre"&&!g.completed&&dt(g.startAt)>dt(now)+900000&&d.proofs?.some(p=>p.url?.startsWith("https://api-web.nhle.com/v1/schedule/")&&/^[a-f0-9]{64}$/.test(p.digest)&&dt(p.observedAt)<=dt(d.observedAt)))nhlArchived.push({g,d,digest:sha(bytes)});}}catch{tally("nhl_archive_unavailable");}
 for(const day of days){
  if(enabled("NHL")&&(!discover||day<=eastern.format(new Date(dt(now)+2*86400000)))){const q=await get("https://api-web.nhle.com/v1/schedule/"+day);if(q)try{for(const g of nhlEvents(q.data))if(g.status==="pre"&&!g.completed)nhlGames.set(g.eventId,{g,proof:q});}catch{}}
  for(const [s,league] of [["NBA","basketball/nba"],["NFL","football/nfl"],["NHL","hockey/nhl"]])if(enabled(s)&&(!discover||s==="NFL"||day<=eastern.format(new Date(dt(now)+2*86400000)))){const q=await get("https://site.api.espn.com/apis/site/v2/sports/"+league+"/scoreboard?dates="+day.replace(/-/g,"")+"&limit=100");if(q)try{for(const g of espnEvents(q.data,s.toLowerCase()))if(g.status==="pre"&&!g.completed)espn.set(s+":"+g.eventId,{g,proof:q});}catch{}}
 }
 if(!nbaGames.length&&!denied.has("www.nba.com")&&enabled("NBA")){
  // cdn.nba.com can refuse runners (403 on 2026-12-09). The official preview pages are read for today and the next two
  // Eastern dates, so next-day slates (after NBA Cup knockout days) are covered.
  for(let k=0;k<3;k++){const day=eastern.format(new Date(dt(now)+k*86400000));try{const source=await require("./nba-official-preview-schedule.cjs").collect(day,now,client,clock);for(const [k,v] of Object.entries(source.excluded??{}))if(v>0)for(let i=0;i<v;i++)tally("nba_preview_excluded_"+k);for(const g of source.games)nbaGames.push({id:String(g.gameId),startAt:g.startAt,teams:[{abbr:g.home,homeAway:"home"},{abbr:g.away,homeAway:"away"}],proof:g.sourceResponseSha256});tally("nba_preview_games_"+source.games.length);}catch(e){tally("nba_preview_unavailable");tally("nba_preview_unavailable_day"+k+"_"+(/^[A-Za-z0-9 _]{1,40}$/.test(String(e?.message??""))?String(e.message).toLowerCase().replace(/ /g,"_"):"unclassified"));}}
 }
 const year=new Date(dt(now)).getUTCFullYear()-(new Date(dt(now)).getUTCMonth()<2?1:0),nhlYear=new Date(dt(now)).getUTCFullYear()-(new Date(dt(now)).getUTCMonth()<7?1:0);let nflDoc=null,nflDigest=null;try{const p=readDocs(root,[year],{allowMissing:true,notAfter:now}).at(-1);nflDoc=p?.doc??null;nflDigest=p?.digest??null;}catch{}
 let nbaIdx=new Map();try{nbaIdx=nbaHistoryIndex(root,now);}catch{result.failures++;}
 const relevant=(s,g)=>discover?dt(g.startAt)>dt(now)+900000&&dt(g.startAt)<=dt(now)+(s==="NFL"?7*24:48)*3600000:future.some(d=>d.sport===s&&close(d.event.commence_time,g.startAt)&&clubs(s,g.teams).some(t=>t.homeAway==="home"&&t.aliases.some(a=>norm(a)===norm(d.event.home_team)))&&clubs(s,g.teams).some(t=>t.homeAway==="away"&&t.aliases.some(a=>norm(a)===norm(d.event.away_team))));
 // nflverse publishes weekly rosters a few days into each week. Until the target week appears, the ESPN id to GSIS id
 // crosswalk may use the latest published week up to two weeks earlier; the player must still be on the same team in the
 // current ESPN roster and map to exactly one GSIS id. Roster-only additions are never made from an earlier week.
 const rosterWeeks=new Set((nflDoc?.rosters??[]).map(x=>x.week));
 const rosterWeek=week=>{if(week===null||rosterWeeks.has(week))return week;for(let w=week-1;w>=week-2;w--)if(rosterWeeks.has(w))return w;return week;};
 async function roster(s,g,week=null){
  const rows=[],proofs=[];
  for(const t of g.teams){
   const league=s==="NBA"?"basketball/nba":"football/nfl",url=s==="NHL"?"https://api-web.nhle.com/v1/roster/"+t.abbr+"/"+nhlYear+(nhlYear+1):"https://site.api.espn.com/apis/site/v2/sports/"+league+"/teams/"+t.id+"/roster";
   const q=await get(url);if(!q)continue;let rr;try{rr=s==="NHL"?nhlRoster(q.data,t):espnRoster(q.data,t);}catch{continue;}
   proofs.push(q.sha256);
   for(const p of rr){const team=code(s,p.team);let playerId=p.playerId;
    if(s==="NBA"){const ids=nbaIdx.get(JSON.stringify([norm(p.name),team]));if(ids?.size!==1)continue;const [id,games]=[...ids.entries()][0];if(games.size<2)continue;playerId=id;}
    if(s==="NFL"){const rs=(nflDoc?.rosters??[]).filter(x=>String(x.espnId)===String(p.playerId)&&x.week===rosterWeek(week)&&code(s,x.team)===team&&norm(x.name)===norm(p.name)&&/^00-\d{7}$/.test(x.gsisId??""));const ids=new Set(rs.map(x=>x.gsisId));if(ids.size!==1)continue;playerId=[...ids][0];}
    rows.push({playerId:String(playerId),name:p.name,team,position:p.position??null,jersey:p.jersey??null});
   }
  }
  return {rows:uniqueRoster(rows),proofs};
 }
 for(const {g,proof} of nhlGames.values())if(relevant("NHL",g)){tally("nhl_schedule_matches");
  const r=await roster("NHL",g),at=clock();if(r.rows.length&&r.proofs.length===2&&dt(at)<dt(g.startAt)-900000)result.events.push({sport:"NHL",eventId:g.eventId,startAt:g.startAt,observedAt:at,teams:clubs("NHL",g.teams),roster:r.rows,identityProofs:[proof.sha256,...r.proofs]});
 }
 for(const [k,{g,proof}] of espn){
  const s=k.split(":")[0];if(s==="NHL"||!relevant(s,g))continue;const pair=gamePair(s,g);let id,extra=[],week=null;tally(s.toLowerCase()+"_espn_schedule_matches");
  if(s==="NBA"){const candidates=nbaGames.filter(x=>samePair(gamePair(s,x),pair)&&close(x.startAt,g.startAt));if(candidates.length!==1){tally("nba_official_schedule_unmatched");continue;}id=candidates[0].id;extra=[candidates[0].proof];}
  else{const candidates=(nflDoc?.games??[]).filter(x=>x.completedScoreObserved===false&&samePair({home:code(s,x.home),away:code(s,x.away)},pair)&&close(x.startAt,g.startAt)&&String(x.espnEventId)===g.eventId);if(candidates.length!==1){tally("nfl_schedule_unmatched");continue;}id=candidates[0].gameId;week=candidates[0].week;extra=nflDigest?[nflDigest]:[];}
  if(s==="NFL"&&rosterWeek(week)!==week)tally("nfl_roster_week_fallback_"+(week-rosterWeek(week)));const r=await roster(s,g,week),at=clock();if(s==="NFL"&&nflDigest&&rosterWeeks.has(week)){const rr=(nflDoc?.rosters??[]).filter(x=>x.week===week&&[pair.home,pair.away].includes(code(s,x.team))&&/^00-\d{7}$/.test(x.gsisId??"")&&x.name).map(x=>({playerId:x.gsisId,team:code(s,x.team),name:x.name,position:x.position??null}));r.rows=uniqueRoster([...r.rows,...rr]);}if(r.rows.length&&dt(at)<dt(g.startAt)-900000)result.events.push({sport:s,eventId:String(id),startAt:g.startAt,observedAt:at,teams:clubs(s,g.teams),roster:r.rows,identityProofs:[proof.sha256,...extra,...r.proofs]});
 }
 // For NHL use independently observed ESPN pregame schedule plus digest-verified earlier official schedule/roster facts.
 for(const {g,proof} of espn.values())if(g.sport==="nhl"&&relevant("NHL",g)){
  const pair=gamePair("NHL",g);
  const matches=nhlArchived.filter(x=>samePair(gamePair("NHL",x.g),pair)&&close(x.g.startAt,g.startAt)).sort((a,b)=>dt(b.d.observedAt)-dt(a.d.observedAt));
  if(new Set(matches.map(x=>x.g.eventId)).size!==1||result.events.some(x=>x.sport==="NHL"&&x.eventId===matches[0]?.g.eventId))continue;
  const x=matches[0],r=x.d.roster.filter(p=>x.g.teams.some(t=>t.id===p.teamId&&t.abbr===p.team)&&x.d.proofs.some(q=>q.teamId===p.teamId&&q.url?.startsWith("https://api-web.nhle.com/v1/roster/"+p.teamId+"/")&&/^[a-f0-9]{64}$/.test(q.digest)&&dt(q.observedAt)<=dt(x.d.observedAt))).map(p=>({playerId:String(p.playerId),name:p.name,team:p.team,position:p.position}));
  const at=clock();if(r.length&&dt(at)<Math.min(dt(g.startAt),dt(x.g.startAt))-900000){result.events.push({sport:"NHL",eventId:x.g.eventId,startAt:x.g.startAt,observedAt:at,teams:clubs("NHL",x.g.teams),roster:uniqueRoster(r),identityProofs:[proof.sha256,x.digest],rosterEvidenceAt:x.d.observedAt,positiveParticipationVerified:false});tally("nhl_archived_schedule_matches");}
 }
 return result;
}
module.exports={collect,officialNBA,clubs,close,uniqueRoster};
