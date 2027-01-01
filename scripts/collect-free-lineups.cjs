"use strict";
// Free backup for confirmed pregame lineups, so a near-game pull does not depend on PropLine alone (owner request).
//  NHL game feed   dressed skaters and goalies once a team has filed exactly 18 skaters and 2 goalies, and each filed scratch
//  ESPN scoreboard the starting goalie, only when ESPN marks that goalie Confirmed
//  ESPN roster     the five NBA starters, only when exactly five are marked for the team
// Before a team files, these feeds list the whole roster or nobody as starting; such a team adds nothing. Official NBA
// injury reports and NFL.com inactives are already read by scripts/context-holds.cjs. Exact game, team and player
// identity only. Restricted storage, counts only in the log. A listing is a pregame report, not proof of participation.
const {createHash}=require("node:crypto"),{canonicalTeam}=require("../src/team-identity-registry.cjs"),{dayClock}=require("./public-morning-readiness.cjs");
const dt=Date.parse,MIN=60000,KIND="restricted_free_lineups_v2",RECEIPT="restricted_free_lineups_receipt_v2",SLOTS=200,MAX_SOURCE=8*1024*1024;
const ROOT="morning/free-lineups-v2/",key=(date,i)=>ROOT+date+"/"+i+".json",receiptKey=(date,i)=>ROOT+date+"/"+i+".receipt.json",rawKey=digest=>ROOT+"sources/"+digest+".json";
const sha=b=>createHash("sha256").update(b).digest("hex"),bytes=x=>Buffer.from(JSON.stringify(x)+"\n");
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
// Which responses one event needs, and the rows they prove. Collector and reader run this same code: the collector's get
// asks the source, the reader's get serves the retained bytes, so a stored row can always be derived again.
const scoreboardOf=e=>"scoreboard|"+e.sport+"|"+eastern(dt(e.startAt));
async function derive(e,get,stats={}){
 const rows=[],from=(id,source,xs)=>xs.map(r=>({...r,sourceKind:source,sourceId:id})),[site,core]=PATH[e.sport],sb=scoreboardOf(e);
 const g=espnGame(e,(await get(sb,"espn",SITE+site+"/scoreboard?dates="+eastern(dt(e.startAt))+"&limit=100"))?.events);
 if(e.sport==="NHL"){
  const id=encodeURIComponent(e.eventId),pbp="play-by-play|"+e.eventId,game=await get(pbp,"nhl",NHL_API+id+"/play-by-play");
  const filed=game?nhlRows(e,game,await get("right-rail|"+e.eventId,"nhl",NHL_API+id+"/right-rail")):[],goalies=g?goalieRows(e,g):[];
  // ESPN's confirmed goalie against the team's own filing: a filed scratch, or a complete list without him, is a
  // conflict. Neither claim about that player is used.
  const clash=new Set(goalies.filter(r=>filed.some(f=>f.team===r.team&&f.playerId===r.playerId&&f.kind==="out")||
   filed.some(f=>f.team===r.team&&f.kind==="available")&&!filed.some(f=>f.team===r.team&&f.playerId===r.playerId&&f.kind==="available")).map(r=>r.playerId));
  stats.conflicts=(stats.conflicts??0)+clash.size;
  rows.push(...from(sb,"espn_scoreboard",goalies.filter(r=>!clash.has(r.playerId))),...from(pbp,"nhl_game_feed",filed.filter(r=>!clash.has(r.playerId))));
 }else if(g)for(const c of g.competitions[0].competitors){
  const rid="event-roster|"+g.id+"|"+c.id,r=await get(rid,"espn",CORE+core+"/events/"+g.id+"/competitions/"+g.id+"/competitors/"+c.id+"/roster");
  const five=(r?.entries??[]).filter(p=>p.starter===true).length;if(five===5)stats.espnFives=(stats.espnFives??0)+1;else continue;
  rows.push(...from(rid,"espn_event_roster",nbaRows(e,teamOf(e,c.homeAway),r.entries,(await get("team-roster|"+e.sport+"|"+c.id,"espn",SITE+site+"/teams/"+c.id+"/roster"))?.athletes)));}
 return rows;
}
// The exact independent event and roster the rows were matched against.
const identityOf=e=>({sport:e.sport,eventId:String(e.eventId),startAt:e.startAt,teams:e.teams.map(t=>({code:t.code,homeAway:t.homeAway})),identityObservedAt:e.observedAt??null,identityProofs:e.identityProofs??[],
 roster:(e.roster??[]).map(p=>({playerId:String(p.playerId),name:p.name,team:p.team,position:p.position??null}))});
async function boundedBody(r){
 if(Number(r.headers.get("content-length"))>MAX_SOURCE)throw Error("too_large");
 const parts=[];let n=0;for await(const c of r.body??[]){n+=c.length;if(n>MAX_SOURCE)throw Error("too_large");parts.push(Buffer.from(c));}
 return Buffer.concat(parts);
}
async function store(a,k,b){await a.putIfAbsent(k,b);const got=await a.read(k);if(!got||!b.equals(got))throw Error("readback_mismatch");}
async function collect(a,{now=Date.now,fetcher=fetch,horizon=50*MIN,delayMs=150,protectedWindow=require("./challenger-pregame-snapshot.cjs").protectedWindow,
 identity=async at=>(await require("./current-independent-identity.cjs").read(a,at)).events}={}){
 const t=now(),out={kind:"free_lineups_status_v1",status:null,requests:0,games:{},confirmedTeams:{},goalies:0,scratches:0,conflicts:0,rows:0,sources:0,failures:{}};
 if(protectedWindow(t))return {...out,status:"protected_window"};
 const events=(await identity(new Date(t).toISOString())).filter(e=>PATH[e.sport]&&dt(e.startAt)>t+15*MIN&&dt(e.startAt)<=t+horizon).map(identityOf);
 if(!events.length)return {...out,status:"no_start_soon"};
 let stopped=null;const denied=new Set(),asked=new Map(),sources=[],raws=new Map();
 const request=async(id,source,url)=>{
  if(denied.has(source))return null;if(protectedWindow(now())){stopped="protected_window";return null;}
  if(out.requests++&&delayMs)await new Promise(r=>setTimeout(r,delayMs));
  try{const r=await fetcher(url,{headers:{accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error("http_"+r.status);
   const raw=await boundedBody(r),d=JSON.parse(raw),digest=sha(raw);raws.set(digest,raw);sources.push({id,source,url,digest,bytes:raw.length,observedAt:new Date(now()).toISOString()});return d;}
  catch(e){const k=source+"_"+(/^(http_\d+|too_large)$/.test(e?.message??"")?e.message:"unavailable");out.failures[k]=(out.failures[k]??0)+1;if(/http_(401|402|403|429)$/.test(k))denied.add(source);return null;}};
 const get=(id,source,url)=>{if(!asked.has(id))asked.set(id,request(id,source,url));return asked.get(id);};
 const rows=[];
 for(const e of events){if(stopped)break;out.games[e.sport]=(out.games[e.sport]??0)+1;rows.push(...await derive(e,get,out));}
 if(stopped||protectedWindow(now()))return {...out,status:"protected_window"};
 for(const s of Object.keys(out.games))out.confirmedTeams[s]=new Set(rows.filter(r=>r.sport===s&&r.kind!=="confirmed_goalie"&&!r.partial).map(r=>r.eventId+r.team)).size;
 out.goalies=rows.filter(r=>r.kind==="confirmed_goalie").length;out.scratches=rows.filter(r=>r.kind==="out").length;out.rows=rows.length;out.sources=sources.length;
 // Source bytes first, then the read, then its receipt: retainedAt is the clock after everything was read back.
 // An empty read is stored too, so a withdrawn lineup is never revived from an earlier read.
 for(const [digest,raw] of raws)await store(a,rawKey(digest),raw);
 const observedAt=new Date(now()).toISOString(),b=bytes({kind:KIND,observedAt,officialParticipationVerified:false,events,sources,failures:out.failures,rows}),{date}=dayClock(dt(observedAt));
 for(let i=0;i<SLOTS;i++)if(await a.putIfAbsent(key(date,i),b)){
  const got=await a.read(key(date,i));if(!got||!b.equals(got))throw Error("readback_mismatch");
  const retainedAt=new Date(now()).toISOString();await store(a,receiptKey(date,i),bytes({kind:RECEIPT,digest:sha(b),sources:[...raws.keys()].sort(),retainedAt}));
  return {...out,status:"archived"};}
 throw Error("free_lineup_slots");
}
// One stored read, checked end to end: receipt, clocks, digests, and every row derived again from the retained bytes.
async function verify(a,x){
 const {d,b,receipt}=x,need=(ok,why)=>{if(!ok)throw Error(why);};
 need(receipt?.kind===RECEIPT&&receipt.digest===sha(b)&&Array.isArray(receipt.sources),"receipt_invalid");
 need(d.officialParticipationVerified===false&&Array.isArray(d.sources)&&Array.isArray(d.rows),"payload_invalid");
 need(dt(d.observedAt)<=dt(receipt.retainedAt)&&d.sources.every(s=>dt(s.observedAt)<=dt(d.observedAt)),"clock_invalid");
 need(new Set(d.sources.map(s=>s.id)).size===d.sources.length&&JSON.stringify([...new Set(d.sources.map(s=>s.digest))].sort())===JSON.stringify(receipt.sources),"sources_invalid");
 const kept=new Map();
 for(const s of d.sources){const raw=/^[a-f0-9]{64}$/.test(s.digest)?await a.read(rawKey(s.digest),{missingOk:true}):null;need(raw&&raw.length===s.bytes&&sha(raw)===s.digest,"source_digest");kept.set(s.id,{...s,json:JSON.parse(raw)});}
 const rows=[];for(const e of d.events)rows.push(...await derive(e,(id,source,url)=>{const s=kept.get(id);need(!s||s.source===source&&s.url===url,"source_identity");return s?.json??null;}));
 need(JSON.stringify(rows)===JSON.stringify(d.rows),"rows_not_reproduced");
 // espnGame allows 30 minutes between the two start clocks; exactStarts names the events where they are equal.
 const exactStarts=new Set(d.events.filter(e=>dt(espnGame(e,kept.get(scoreboardOf(e))?.json?.events)?.date)===dt(e.startAt)).map(e=>e.sport+"|"+e.eventId));
 return {exactStarts,rows:rows.map(r=>({...r,observedAt:kept.get(r.sourceId).observedAt,sourceDigest:kept.get(r.sourceId).digest}))};
}
// The newest read of each game observed within 75 minutes before the clock, for games starting more than 15 minutes later.
// Only that read counts. If it is empty, unverified or damaged the game has no free lineup; an earlier read never returns.
async function newestReads(a,at){
 const t=dt(at),found=[],newest=new Map(),checked=new Map(),diagnostics={reads:0,unreadable:0,games:{}};if(!Number.isFinite(t))throw Error("free_lineup_clock");
 for(const date of new Set([dayClock(t-75*MIN).date,dayClock(t).date]))for(let i=0;i<SLOTS;i++){
  const b=await a.read(key(date,i),{missingOk:true});if(!b)break;let d=null;try{d=JSON.parse(b);}catch{}
  // Without a readable clock and game list the read could concern any game, so nothing from this archive is used.
  if(d?.kind!==KIND||!Number.isFinite(dt(d.observedAt))||!Array.isArray(d.events)||d.events.some(e=>!PATH[e?.sport]||!e.eventId||!Number.isFinite(dt(e.startAt)))){diagnostics.unreadable++;continue;}
  if(!(dt(d.observedAt)<=t&&t-dt(d.observedAt)<=75*MIN))continue;
  const rb=await a.read(receiptKey(date,i),{missingOk:true});let receipt=null;try{receipt=rb&&JSON.parse(rb);}catch{}
  found.push({d,b,receipt});diagnostics.reads++;}
 const entries=[];if(diagnostics.unreadable)return {entries,diagnostics};
 for(const x of found)for(const e of x.d.events){const k=e.sport+"|"+e.eventId,o=newest.get(k);if(!o||dt(x.d.observedAt)>=dt(o.x.d.observedAt))newest.set(k,{x,e});}
 for(const {x,e} of newest.values()){
  if(!(dt(e.startAt)>t+15*MIN))continue;
  if(!checked.has(x))checked.set(x,!x.receipt?{hold:"receipt_missing"}:!(dt(x.receipt.retainedAt)<=t)?{hold:"receipt_after_clock"}:
   await verify(a,x).then(v=>v,err=>({hold:/^[a-z_]+$/.test(err?.message??"")?err.message:"source_unreadable"})));
  const c=checked.get(x),own=(c.rows??[]).filter(r=>r.sport===e.sport&&r.eventId===e.eventId),status=c.hold??(own.length?"verified":"empty");
  diagnostics.games[status]=(diagnostics.games[status]??0)+1;
  entries.push({e,status,readAt:x.d.observedAt,exactStart:!!c.exactStarts?.has(e.sport+"|"+e.eventId),retainedAt:c.hold?null:x.receipt.retainedAt,
   rows:own.map(r=>({...r,retainedAt:x.receipt.retainedAt,digest:x.receipt.digest,source:"free",officialParticipationVerified:false}))});}
 return {entries,diagnostics};
}
async function inspect(a,at){
 const {entries,diagnostics}=await newestReads(a,at);
 return {rows:entries.flatMap(x=>x.rows),games:entries.map(({e,status,retainedAt})=>({sport:e.sport,eventId:e.eventId,startAt:e.startAt,status,retainedAt})),diagnostics};
}
const read=async(a,at)=>(await inspect(a,at)).rows;
// Positive research claims: the five NBA starters ESPN lists for a team, from the newest verified read only. reports are
// the injury and lineup rows the caller holds from other sources; they are required, so leaving them out is never silent.
// One report against the five, or a start clock that is not exactly equal, holds the whole team. A player outside the
// five gets no claim: these rows never say that someone is on the bench, available or playing.
const AGAINST=/^(out|inactive|doubtful|questionable|news_ruled_out|nba_not_listed_starter)$/i;
async function listedStarters(a,at,reports){
 if(!Array.isArray(reports))throw Error("starter_reports_required");
 const {entries,diagnostics}=await newestReads(a,at),claims=[],holds={},hold=k=>{holds[k]=(holds[k]??0)+1;},games=entries.filter(x=>x.e.sport==="NBA");
 for(const {e,rows,exactStart,readAt} of games){
  const codes=e.teams.map(t=>canonicalTeam("NBA",t.code)),id=String(e.eventId);
  const same=games.filter(x=>dt(x.e.startAt)===dt(e.startAt)&&x.e.teams.some(t=>codes.includes(canonicalTeam("NBA",t.code)))).length;
  for(const team of new Set(rows.filter(r=>r.kind==="nba_published_starter").map(r=>r.team))){
   const five=rows.filter(r=>r.kind==="nba_published_starter"&&r.team===team),ids=new Set(five.map(r=>r.playerId)),opponent=codes.find(c=>c!==team);
   if(five.length!==5||ids.size!==5){hold("five_incomplete");continue;}
   if(!exactStart){hold("start_not_exact");continue;}
   if(codes.length!==2||!opponent||!codes.includes(team)||same!==1){hold("event_not_unique");continue;}
   if(!(dt(e.identityObservedAt)<=dt(readAt))){hold("identity_clock");continue;}
   if([...ids].some(p=>e.roster.filter(q=>String(q.playerId)===p).length!==1)){hold("player_not_unique");continue;}
   const known=reports.filter(r=>r?.sport==="NBA"&&String(r.eventId)===id&&!(dt(r.retainedAt)>dt(at)));
   const listedElsewhere=known.filter(r=>r.kind==="nba_published_starter"&&canonicalTeam("NBA",r.team)===team);
   if(known.some(r=>ids.has(String(r.playerId))&&(AGAINST.test(r.kind??"")||canonicalTeam("NBA",r.team)!==team||dt(r.startAt)!==dt(e.startAt)))||
    listedElsewhere.some(r=>!ids.has(String(r.playerId)))){hold("conflicting_report");continue;}
   claims.push(...five.map(r=>({sport:"NBA",eventId:id,startAt:e.startAt,team,opponent,playerId:r.playerId,kind:"espn_listed_starter",role:"starter",source:"ESPN",sourceKind:r.sourceKind,
    sourceDigest:r.sourceDigest,digest:r.digest,observedAt:r.observedAt,retainedAt:r.retainedAt,researchOnly:true,officialParticipationVerified:false})));
  }
 }
 return {claims,holds,teams:claims.length/5,diagnostics};
}
// PropLine rows first. A team's free lineup is used only when PropLine has no confirmed lineup for that team, and a
// free goalie only when PropLine names none, so the two sources can never contradict each other for one team.
function fill(primary,free){
 const id=r=>JSON.stringify([r.sport,String(r.eventId),dt(r.startAt),canonicalTeam(r.sport,r.team)??r.team]),lineup=r=>!r.reportScope&&r.providerStatus==="confirmed";
 const teams=new Set(primary.filter(lineup).map(id)),goalies=new Set(primary.filter(r=>lineup(r)&&r.kind==="confirmed_goalie").map(id));
 const scratched=new Set(primary.filter(r=>r.kind==="out").map(r=>id(r)+r.playerId));
 return [...primary,...free.filter(r=>r.kind==="confirmed_goalie"?!goalies.has(id(r))&&!scratched.has(id(r)+r.playerId):!teams.has(id(r)))];
}
module.exports={collect,read,inspect,listedStarters,fill,nhlRows,goalieRows,nbaRows,espnGame};
