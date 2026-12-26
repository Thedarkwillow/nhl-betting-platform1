"use strict";
// Historical starter position proof only. Both the official NBA final and the
// independent ESPN final must agree on identity, stat totals and starter role.
const {sha}=require("./morning-board-identity-join.cjs");
const shot=require("./nba-shot-zone-paper.cjs"),role=require("./morning-court-ice-role-shadow.cjs");
const {parsePage}=require("./nba-official-web-boxscore.cjs");
const {matchHeader}=require("./nba-independent-shot-fallback.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const dt=Date.parse,now=()=>new Date().toISOString(),n=x=>Number.isSafeInteger(x)&&x>=0;
const canon=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const exact={PG:"G",SG:"G",SF:"F",PF:"F",C:"C"};
const names={points:["PTS","points"],rebounds:["REB","reboundsTotal"],assists:["AST","assists"],threePointersMade:["3PT","threePointersMade"],steals:["STL","steals"],blocks:["BLK","blocks"],turnovers:["TO","turnovers"]};
const alias=x=>({NY:"NYK",GS:"GSW",NO:"NOP",SA:"SAS",WSH:"WAS",UTAH:"UTA"}[x]??x);
function derive(target,official,external,espnId,at){
 const d=target.doc,g=parsePage(official.toString("utf8"))?.game,s=JSON.parse(external);
 if(!g||String(g.gameId)!==target.id||g.gameStatus!==3||dt(g.gameTimeUTC)!==dt(d.startAt)||!(dt(d.startAt)<dt(at))||
    g.homeTeam.teamTricode!==target.home||g.awayTeam.teamTricode!==target.away||
    String(s.header?.id)!==String(espnId)||!matchHeader(s.header?.competitions?.[0],d)||s.boxscore?.players?.length!==2)throw Error("starter_event_unverified");
 const rows=[];
 for(const t of [g.homeTeam,g.awayTeam]){
  const team=t.teamTricode,opponent=team===target.home?target.away:target.home,officialPlayers=t.players.filter(p=>[true,1,"1"].includes(p.starter));
  const box=s.boxscore.players.filter(x=>alias(x.team?.abbreviation)===team);
  if(officialPlayers.length!==5||box.length!==1)throw Error("starter_side_unverified");
  const blocks=box[0].statistics?.filter(x=>Object.values(names).every(([label])=>x.labels?.includes(label)));
  if(blocks?.length!==1)throw Error("starter_box_schema");
  const block=blocks[0],athletes=block.athletes?.filter(x=>x.starter===true&&x.didNotPlay!==true);
  if(athletes?.length!==5)throw Error("starter_side_unverified");
  const side=[];
  for(const a of athletes){
   const label=a.athlete?.position?.abbreviation;
   if(!Object.hasOwn(exact,label))throw Error("starter_exact_position_missing");
   const p=officialPlayers.filter(x=>canon([x.firstName,x.familyName].filter(Boolean).join(" "))===canon(a.athlete?.displayName));
   if(p.length!==1||![label,exact[label]].includes(p[0].position))throw Error("starter_position_disagreement");
   const x=p[0],native=d.rows.filter(r=>r.playerId===x.personId&&r.team===team&&r.opponent===opponent&&r.appeared===true&&r.identityVerified===true&&r.officialGameFinalVerified===true);
   if(native.length!==1||!(native[0].minutes>0&&native[0].minutes<=75))throw Error("starter_native_identity");
   const m=/^PT(\d+)M(\d+(?:\.\d+)?)S$/.exec(x.statistics?.minutes??"");
   if(!m||Math.abs(+m[1]+ +m[2]/60-native[0].minutes)>.0001)throw Error("starter_minutes_disagreement");
   const stats={};
   for(const [k,[label,nativeLabel]] of Object.entries(names)){
    const col=block.labels.indexOf(label),raw=String(a.stats?.[col]??""),v=k==="threePointersMade"?(/^\d+-\d+$/.test(raw)?Number(raw.split("-")[0]):NaN):(/^\d+$/.test(raw)?Number(raw):NaN);
    if(!n(v)||v!==x.statistics[nativeLabel]||v!==native[0][k])throw Error("starter_stats_disagreement");
    stats[k]=v;
   }
   for(const [k,parts] of Object.entries({pra:["points","rebounds","assists"],pr:["points","rebounds"],pa:["points","assists"],ra:["rebounds","assists"]}))stats[k]=parts.reduce((v,k)=>v+stats[k],0);
   side.push({eventId:target.id,playerId:String(x.personId),team,opponent,startAt:d.startAt,position:label,minutes:native[0].minutes,stats});
  }
  if(new Set(side.map(p=>p.position)).size!==5||new Set(side.map(p=>p.playerId)).size!==5)throw Error("starter_side_unverified");
  rows.push(...side);
 }
 return rows;
}
async function collect(archive,{clock=now,fetcher=shot.fetchBytes,root=ROOT,events=[]}={}){
 // The owner cleared the source-rights hold on December 25, 2026 (Pacific). This collector still needs the official game
 // page, which answered 403 to our runners, so it stays off: a denied host is not probed again. V5 reads NBA positions
 // from the partner board instead (scripts/v5-player-positions-archive.cjs). Fixture injection remains for offline tests.
 if(fetcher===shot.fetchBytes)return {status:"official_page_access_denied",sourceRequests:0,paidRequests:0,blockedSources:["www.nba.com","cdn.nba.com"],positiveParticipationVerified:false};
 const at=clock(),season=String(Number(at.slice(0,4))-(Number(at.slice(5,7))<8?1:0)).slice(-2),day=at.slice(0,10);
 const prev=await role.readPacket(archive,"NBA",at);
 if(prev?.observedAt.slice(0,10)===day&&prev.kind.endsWith("_v2"))return {status:"existing_nba_position_packet",games:new Set(prev.rows.map(x=>x.eventId)).size,paidRequests:0};
 const prior=prev?.kind.endsWith("_v2")?prev.rows.filter(x=>x.eventId.slice(3,5)===season&&dt(at)-dt(x.startAt)<=60*86400000):[];
 const known=new Map();for(const p of prior)if(!known.has(p.eventId))known.set(p.eventId,{eventId:p.eventId,startAt:p.startAt,home:p.team,away:p.opponent});
 const todo=shot.prioritize(shot.retained(root,at).filter(x=>!known.has(x.id)),[{games:[...known.values()]}],events,at).slice(0,4);
 const dates=new Map(),rows=[...prior],digests=new Set(prior.length?prev.sourceDigests:[]),failures={};let requests=0,verified=0,denied=false;
 const get=async url=>{if(requests>=12)throw Error("request_budget");requests++;return fetcher(url);};
 for(const t of todo){
  if(denied)break;
  try{
   const date=t.doc.rows[0].gameDate.replaceAll("-","");
   if(!/^\d{8}$/.test(date))throw Error("starter_event_unverified");
   if(!dates.has(date))dates.set(date,await get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates="+date+"&limit=100"));
   const scoreboard=dates.get(date),matched=JSON.parse(scoreboard).events?.filter(e=>matchHeader(e.competitions?.[0],t.doc))??[];
   if(matched.length!==1||!/^\d+$/.test(String(matched[0].id)))throw Error("starter_event_unverified");
   const e=String(matched[0].id),raw=await get(t.url),secondary=await get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event="+e);
   const result=derive(t,raw,secondary,e,clock());rows.push(...result);verified++;
   for(const h of [sha(t.raw),sha(scoreboard),sha(raw),sha(secondary)])digests.add(h);
  }catch(e){const k=/^(starter_[a-z_]+|source_http_\d+|request_budget)$/.test(e.message)?e.message:"starter_source_unavailable";failures[k]=(failures[k]??0)+1;if(/^source_http_(401|403|429)$/.test(k))denied=true;}
 }
 if(!verified)return {status:prior.length?"existing_position_history_no_new_games":"no_verified_nba_position_games",existingGames:known.size,sourceRequests:requests,failures,paidRequests:0};
 const d={kind:"independent_court_ice_position_packet_v2",sport:"NBA",observedAt:clock(),sourceDigests:[...digests],rows};
 return {...await role.persist(Buffer.from(JSON.stringify(d)+"\n"),archive,clock),newGames:verified,newRows:verified*10,sourceRequests:requests,failures,positiveParticipationVerified:false};
}
module.exports={derive,collect};
