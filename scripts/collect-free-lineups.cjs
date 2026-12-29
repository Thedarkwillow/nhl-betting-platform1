"use strict";
// Free backup for confirmed pregame lineups, so a near-game pull does not depend on PropLine alone (owner request).
//  NHL game feed   dressed skaters and goalies once a team has filed exactly 18 skaters and 2 goalies, and each filed scratch
//  ESPN scoreboard the starting goalie, only when ESPN marks that goalie Confirmed
//  ESPN roster     the five NBA starters, only when exactly five are marked for the team
// Before a team files, these feeds list the whole roster or nobody as starting; such a team adds nothing. Official NBA
// injury reports and NFL.com inactives are already read by scripts/context-holds.cjs. Exact game, team and player
// identity only. Restricted storage, counts only in the log. A listing is a pregame report, not proof of participation.
const {createHash}=require("node:crypto"),{canonicalTeam}=require("../src/team-identity-registry.cjs"),{dayClock}=require("./public-morning-readiness.cjs");
const dt=Date.parse,MIN=60000,KIND="restricted_free_lineups_v1",key=(date,i)=>"morning/free-lineups-v1/"+date+"/"+i+".json",sha=b=>createHash("sha256").update(b).digest("hex");
const norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const SITE="https://site.api.espn.com/apis/site/v2/sports/",CORE="https://sports.core.api.espn.com/v2/sports/",NHL_API="https://api-web.nhle.com/v1/gamecenter/";
const PATH={NBA:["basketball/nba","basketball/leagues/nba"],NHL:["hockey/nhl","hockey/leagues/nhl"]};
const eastern=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t)).replace(/-/g,"");
const teamOf=(e,side)=>canonicalTeam(e.sport,e.teams?.find(t=>t.homeAway===side)?.code);
const rowOf=(e,team,playerId,kind,role=null)=>({sport:e.sport,eventId:String(e.eventId),startAt:e.startAt,team,playerId:String(playerId),kind,role,providerStatus:"confirmed"});
const listed=(e,team)=>new Map((e.roster??[]).filter(p=>canonicalTeam(e.sport,p.team)===team).map(p=>[String(p.playerId),p]));
// The provider's name must match exactly one rostered player of that team.
const byName=(e,team,name)=>{const hits=[...listed(e,team).values()].filter(p=>name&&norm(p.name)===norm(name));return hits.length===1?String(hits[0].playerId):null;};
function nhlRows(e,game,rail){
 const out=[];if(String(game?.id)!==String(e.eventId)||dt(game.startTimeUTC)!==dt(e.startAt)||!["FUT","PRE"].includes(game.gameState))return out;
 for(const [side,src] of [["home",game.homeTeam],["away",game.awayTeam]]){
  const team=teamOf(e,side);if(!team||canonicalTeam("NHL",src?.abbrev)!==team)continue;
  const spots=(game.rosterSpots??[]).filter(p=>p.teamId===src.id),ids=new Set(spots.map(p=>String(p.playerId))),goalies=spots.filter(p=>p.positionCode==="G").length;
  if(!ids.size||ids.size!==spots.length)continue;
  // A complete team lists 18 skaters and 2 goalies. Before that, scratches are filed one by one: each is used, but the
  // rest of the list is still the whole roster and says nothing about who dresses.
  const complete=ids.size===20&&goalies===2,known=listed(e,team),scratched=(rail?.gameInfo?.[side+"Team"]?.scratches??[]).map(p=>String(p.id));
  if(complete)for(const id of ids)if(known.has(id)&&!scratched.includes(id))out.push(rowOf(e,team,id,"available","dressed"));
  for(const id of new Set(scratched))if(known.has(id)&&!ids.has(id))out.push({...rowOf(e,team,id,"out","scratch"),...(complete?{}:{partial:true})});
 }
 return out;
}
// The ESPN game of an exact event: same home and away team and the same start within 30 minutes, not started.
function espnGame(e,events){
 const hits=(events??[]).filter(x=>{const c=x?.competitions?.[0]?.competitors??[],code=s=>canonicalTeam(e.sport,c.find(t=>t.homeAway===s)?.team?.abbreviation);
  return x.status?.type?.state==="pre"&&Math.abs(dt(x.date)-dt(e.startAt))<=30*MIN&&code("home")&&code("home")===teamOf(e,"home")&&code("away")===teamOf(e,"away");});
 return hits.length===1?hits[0]:null;
}
function goalieRows(e,game){
 const out=[];for(const c of game?.competitions?.[0]?.competitors??[]){
  const team=teamOf(e,c.homeAway),ps=(c.probables??[]).filter(p=>p.name==="probableStartingGoalie");if(!team||ps.length!==1||ps[0].status?.type!=="confirmed")continue;
  const id=byName(e,team,ps[0].athlete?.fullName??ps[0].athlete?.displayName);if(id&&/^G/i.test(listed(e,team).get(id).position??""))out.push(rowOf(e,team,id,"confirmed_goalie","starting_goalie"));}
 return out;
}
// The game roster gives short names only ("Booker"), so full names come from ESPN's team roster by athlete ID.
function nbaRows(e,team,entries,athletes){
 const five=(entries??[]).filter(p=>p.starter===true);if(!team||five.length!==5||new Set(five.map(p=>String(p.playerId))).size!==5)return [];
 const names=new Map((athletes??[]).map(p=>[String(p.id),p.fullName??p.displayName])),ids=five.map(p=>byName(e,team,names.get(String(p.playerId))));if(ids.some(x=>!x)||new Set(ids).size!==5)return [];
 return ids.map(id=>rowOf(e,team,id,"nba_published_starter","starter"));
}
async function collect(a,{now=Date.now,fetcher=fetch,horizon=50*MIN,delayMs=150,protectedWindow=require("./challenger-pregame-snapshot.cjs").protectedWindow,
 identity=async at=>(await require("./current-independent-identity.cjs").read(a,at)).events}={}){
 const t=now(),out={kind:"free_lineups_status_v1",status:null,requests:0,games:{},confirmedTeams:{},goalies:0,scratches:0,rows:0,failures:{}};
 if(protectedWindow(t))return {...out,status:"protected_window"};
 const events=(await identity(new Date(t).toISOString())).filter(e=>PATH[e.sport]&&dt(e.startAt)>t+15*MIN&&dt(e.startAt)<=t+horizon);
 if(!events.length)return {...out,status:"no_start_soon"};
 let stopped=null;const denied=new Set();
 const get=async(source,url)=>{
  if(denied.has(source))return null;if(protectedWindow(now())){stopped="protected_window";return null;}
  if(out.requests++&&delayMs)await new Promise(r=>setTimeout(r,delayMs));
  try{const r=await fetcher(url,{headers:{accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error("http_"+r.status);return await r.json();}
  catch(e){const k=source+"_"+(/^http_\d+$/.test(e?.message??"")?e.message:"unavailable");out.failures[k]=(out.failures[k]??0)+1;if(/http_(401|402|403|429)$/.test(k))denied.add(source);return null;}};
 const rows=[],boards=new Map();
 for(const e of events){
  if(stopped)break;out.games[e.sport]=(out.games[e.sport]??0)+1;const [site,core]=PATH[e.sport],day=e.sport+eastern(dt(e.startAt));
  if(!boards.has(day))boards.set(day,(await get("espn",SITE+site+"/scoreboard?dates="+eastern(dt(e.startAt))+"&limit=100"))?.events??[]);
  const g=espnGame(e,boards.get(day));
  if(e.sport==="NHL"){
   if(g)rows.push(...goalieRows(e,g));
   const id=encodeURIComponent(e.eventId),game=await get("nhl",NHL_API+id+"/play-by-play");if(game)rows.push(...nhlRows(e,game,await get("nhl",NHL_API+id+"/right-rail")));
  }else if(g)for(const c of g.competitions[0].competitors){const r=await get("espn",CORE+core+"/events/"+g.id+"/competitions/"+g.id+"/competitors/"+c.id+"/roster");
   const five=(r?.entries??[]).filter(p=>p.starter===true).length;if(five===5)out.espnFives=(out.espnFives??0)+1;else continue;
   rows.push(...nbaRows(e,teamOf(e,c.homeAway),r.entries,(await get("espn",SITE+site+"/teams/"+c.id+"/roster"))?.athletes));}
 }
 if(stopped||protectedWindow(now()))return {...out,status:"protected_window"};
 for(const s of Object.keys(out.games))out.confirmedTeams[s]=new Set(rows.filter(r=>r.sport===s&&r.kind!=="confirmed_goalie"&&!r.partial).map(r=>r.eventId+r.team)).size;
 out.goalies=rows.filter(r=>r.kind==="confirmed_goalie").length;out.scratches=rows.filter(r=>r.kind==="out").length;out.rows=rows.length;
 // An empty read is stored too, so a withdrawn lineup is never revived from an earlier read.
 const observedAt=new Date(now()).toISOString(),b=Buffer.from(JSON.stringify({kind:KIND,observedAt,events:events.map(e=>[e.sport,String(e.eventId)]),failures:out.failures,rows})+"\n"),{date}=dayClock(dt(observedAt));
 for(let i=0;i<200;i++)if(await a.putIfAbsent(key(date,i),b)){const got=await a.read(key(date,i));if(!got||!b.equals(got))throw Error("readback_mismatch");return {...out,status:"archived"};}
 throw Error("free_lineup_slots");
}
// Newest stored read of each game within 75 minutes before the clock, for games starting more than 15 minutes later.
async function read(a,at){
 const t=dt(at),newest=new Map();
 for(const date of new Set([dayClock(t-75*MIN).date,dayClock(t).date]))for(let i=0;i<200;i++){
  const b=await a.read(key(date,i),{missingOk:true});if(!b)break;const d=JSON.parse(b);
  if(d.kind!==KIND||!Array.isArray(d.rows)||!Array.isArray(d.events)||!(dt(d.observedAt)<=t&&t-dt(d.observedAt)<=75*MIN))continue;
  for(const [sport,id] of d.events){const k=sport+"|"+id,o=newest.get(k);if(!o||dt(d.observedAt)>=dt(o.at))newest.set(k,{at:d.observedAt,rows:d.rows.filter(r=>r.sport===sport&&r.eventId===id&&dt(r.startAt)>t+15*MIN).map(r=>({...r,retainedAt:d.observedAt,digest:sha(b),source:"free"}))});}
 }
 return [...newest.values()].flatMap(x=>x.rows);
}
// PropLine rows first. A team's free lineup is used only when PropLine has no confirmed lineup for that team, and a
// free goalie only when PropLine names none, so the two sources can never contradict each other for one team.
function fill(primary,free){
 const id=r=>JSON.stringify([r.sport,String(r.eventId),dt(r.startAt),canonicalTeam(r.sport,r.team)??r.team]),lineup=r=>!r.reportScope&&r.providerStatus==="confirmed";
 const teams=new Set(primary.filter(lineup).map(id)),goalies=new Set(primary.filter(r=>lineup(r)&&r.kind==="confirmed_goalie").map(id));
 const scratched=new Set(primary.filter(r=>r.kind==="out").map(r=>id(r)+r.playerId));
 return [...primary,...free.filter(r=>r.kind==="confirmed_goalie"?!goalies.has(id(r))&&!scratched.has(id(r)+r.playerId):!teams.has(id(r)))];
}
module.exports={collect,read,fill,nhlRows,goalieRows,nbaRows,espnGame};
