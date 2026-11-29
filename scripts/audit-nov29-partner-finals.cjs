"use strict";
const {createHash}=require("node:crypto");
const {makeArchive}=require("../src/morning-r2-archive.cjs");
const {COLUMNS,SOURCE,offeredSides}=require("../src/partner-prizepicks-board.cjs");
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const nfl=require("../src/nfl-market-registry.cjs");
const {normalizeBoxscore}=require("../src/boxscore.cjs");
const DAY="2026-11-29", SLOT="06";
const RECEIPTS={
 NHL:{count:499,observedAt:"2026-11-29T14:28:25.230Z",sha256:"79461f11733f3f59c358b60b375cf6fc99b2cb4459fd762c979ec25ae89f6159"},
 NFL:{count:7222,observedAt:"2026-11-29T14:28:25.737Z",sha256:"6369dee6519422d83bd40da2e305205169376072f27f5dea736e9aa3151e83b2"}
};
const nhlApi="https://api-web.nhle.com/v1/";
const espnApi="https://site.api.espn.com/apis/site/v2/sports/football/nfl/";
const TIMED=/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/;
const unix=v=>typeof v==="number"&&Number.isSafeInteger(v)&&((v>=946684800&&v<=4102444800)||(v>=946684800000&&v<=4102444800000));
const clock=v=>{
 if(unix(v))return v<1e11?v*1000:v;
 if(typeof v!=="string"||!TIMED.test(v))return NaN;
 return Date.parse(v.replace(" ","T"));
};
function clockKind(v){
 if(v==null||v==="")return "missing";
 if(typeof v==="number")return unix(v)?"unix_numeric":"unusable_numeric";
 if(typeof v!=="string")return "non_string_non_numeric";
 if(TIMED.test(v))return v.endsWith("Z")?"zoned_z":"explicit_offset";
 if(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?$/.test(v))return "no_timezone";
 return /^\d+$/.test(v)?"numeric_string":"unknown_string_format";
}
const dateFor=(t,zone)=>new Intl.DateTimeFormat("en-CA",{timeZone:zone,dateStyle:"short"}).format(new Date(t));
const team=(sport,x)=>{
 if(typeof x!=="string"||!/^[A-Z]{2,4}$/.test(x))return null;
 return (sport==="NHL"?{LA:"LAK",NJ:"NJD",SJ:"SJS",TB:"TBL",VGS:"VGK",WSH:"WSH",MON:"MTL",NAS:"NSH"}:
 {LAR:"LAR",LA:"LAR",JAC:"JAX",WSH:"WAS",AZ:"ARI",LV:"LV",OAK:"LV"})[x]??x;
};
const name=x=>typeof x==="string"?x.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,""):"";
const id=x=>typeof x==="string"&&x.length>0;
const isNumber=x=>typeof x==="number"&&Number.isFinite(x);
const numeric=x=>isNumber(x)?x:typeof x==="string"&&/^-?\d+$/.test(x)?Number(x):null;
const inc=(o,k,n=1)=>{o[k]=(o[k]??0)+n;};
const sha=x=>createHash("sha256").update(x).digest("hex");

function decode(bytes,sport,expected=RECEIPTS[sport]){
 if(!expected||!Buffer.isBuffer(bytes)||sha(bytes)!==expected.sha256)throw Error("capture_digest_mismatch");
 const doc=JSON.parse(bytes.toString("utf8"));
 if(doc.kind!=="original_partner_projection_snapshot_v1"||doc.sport!==sport||doc.source!==SOURCE||
   doc.nativeAppEntitlementVerified!==false||doc.observedAt!==expected.observedAt||!sameSlot(doc.observedAt,DAY,SLOT)||
   JSON.stringify(doc.columns)!==JSON.stringify(COLUMNS)||!Array.isArray(doc.rows)||doc.rows.length!==expected.count)
  throw Error("capture_contract_mismatch");
 const ids=new Set();
 return {capturedAt:doc.observedAt,rows:doc.rows.map(row=>{
  if(!Array.isArray(row)||row.length!==COLUMNS.length||!id(row[0])||ids.has(row[0]))throw Error("capture_row_integrity_failure");
  ids.add(row[0]);return Object.fromEntries(COLUMNS.map((key,i)=>[key,row[i]]));
 })};
}

// Narrow maps use named stat fields only. Do not translate "Shots" to Shots on Goal, "INT" to
// offensive interceptions, or fantasy/combos to a single boxscore stat.
const NHL_MARKETS={
 "shots on goal":"shotsOnGoal","sog":"shotsOnGoal","goals":"goals","assists":"assists","points":"points",
 "blocked shots":"blockedShots","blocks":"blockedShots","hits":"hits","saves":"saves","goalie saves":"saves",
 "goals against":"goalsAgainst","goals allowed":"goalsAgainst","goalie goals allowed":"goalsAgainst",
 "plus/minus":"plusMinus","faceoffs won":"faceoffsWon","faceoff wins":"faceoffsWon"
};
const NFL_FIELDS={
 passing:{passing_yards:["YDS"],passing_attempts:["C/ATT",1],passing_completions:["C/ATT",0],
  passing_touchdowns:["TD"],interceptions_thrown:["INT"],longest_completion:["LONG"]},
 rushing:{rushing_yards:["YDS"],rushing_attempts:["CAR"],rushing_touchdowns:["TD"],longest_rush:["LONG"]},
 receiving:{receiving_yards:["YDS"],receptions:["REC"],receiving_targets:["TGTS"],receiving_touchdowns:["TD"],longest_reception:["LONG"]},
 kicking:{fg_made:["FG",0],fg_attempts:["FG",1],pat_made:["XP",0],pat_attempts:["XP",1],kicking_points:["PTS"],fg_longest_made:["LONG"]}
};
const NFL_SUPPORTED=new Set(Object.values(NFL_FIELDS).flatMap(Object.keys));
const NFL_EXACT_ALIASES={"pass yards":"passing_yards","rush yards":"rushing_yards","rec yards":"receiving_yards",
 "pass tds":"passing_touchdowns","rush tds":"rushing_touchdowns","rec tds":"receiving_touchdowns",
 "passing touchdowns":"passing_touchdowns","rushing touchdowns":"rushing_touchdowns","receiving touchdowns":"receiving_touchdowns",
 "passing tds":"passing_touchdowns","rushing tds":"rushing_touchdowns","receiving tds":"receiving_touchdowns",
 "fg made":"fg_made","pat made":"pat_made","extra points made":"pat_made","interceptions thrown":"interceptions_thrown",
 "kicking points":"kicking_points","passing attempts":"passing_attempts","passing completions":"passing_completions"};
function scope(sport,r){
 const base=typeof r.period==="string"&&r.period.trim()?r.period:null;
 if(!base)return {period:"unknown",market:"unknown",supported:false};
 const label=String(r.market||"").trim().toLowerCase();
 if(sport==="NHL"){
  const period=/^(full|full game|game)$/i.test(base)?"full_game":/^(?:1P|1st Period|Period 1)$/i.test(base)?"period_1":
   /^(?:2P|2nd Period|Period 2)$/i.test(base)?"period_2":/^(?:3P|3rd Period|Period 3)$/i.test(base)?"period_3":"other_period";
  const market=Object.hasOwn(NHL_MARKETS,label)?NHL_MARKETS[label]:"unknown";
  return {period,market,supported:period==="full_game"&&market!=="unknown"};
 }
 const known=nfl.classifyMarket("prizepicks",r.market,{period:base});
 const period=known.period??nfl.classifyPeriod(base)??"unknown";
 const alias=Object.hasOwn(NFL_EXACT_ALIASES,label)?NFL_EXACT_ALIASES[label]:null;
 const market=known.marketId??(known.reason==="undocumented_or_new_market"?alias:null)??"unknown";
 return {period,market,supported:period==="full_game"&&NFL_SUPPORTED.has(market)};
}

function schedule(sport,payload){
 const games=new Map();
 if(sport==="NHL"){
  if(!Array.isArray(payload?.gameWeek))throw Error("schedule_contract");
  for(const d of payload.gameWeek)for(const g of d.games??[]){
   const h=team(sport,g.homeTeam?.abbrev),a=team(sport,g.awayTeam?.abbrev),start=clock(g.startTimeUTC);
   if(!Number.isSafeInteger(g.id)||!h||!a||!Number.isFinite(start))continue;
   games.set(String(g.id),{gameId:String(g.id),h,a,start,final:["FINAL","OFF"].includes(g.gameState)&&
    isNumber(g.homeTeam?.score)&&isNumber(g.awayTeam?.score)});
  }
 } else {
  if(!Array.isArray(payload?.events))throw Error("schedule_contract");
  for(const e of payload.events){
   const g=e.competitions?.length===1?e.competitions[0]:null;
   const h=g?.competitors?.find(c=>c.homeAway==="home"),a=g?.competitors?.find(c=>c.homeAway==="away");
   const ht=team(sport,h?.team?.abbreviation),at=team(sport,a?.team?.abbreviation),start=clock(g?.date??e.date);
   const stat=g?.status?.type??e.status?.type;
   if(!id(e.id)||!/^\d+$/.test(e.id)||!ht||!at||!Number.isFinite(start))continue;
   games.set(e.id,{gameId:e.id,h:ht,a:at,start,final:stat?.completed===true&&stat.name==="STATUS_FINAL"&&
    numeric(h?.score)!==null&&numeric(a?.score)!==null});
  }
 }
 return games;
}

function matchGame(sport,r,games){
 const start=clock(r.eventStartsAt),t=team(sport,r.team),opp=team(sport,r.opponent);
 if(!Number.isFinite(start)||!t||!opp||t===opp)return {reason:"missing_event_team_or_start"};
 const pool=[...games.values()].filter(g=>((g.h===t&&g.a===opp)||(g.a===t&&g.h===opp))&&
  Math.abs(g.start-start)<=15*60000);
 if(!pool.length)return {reason:"no_independent_event_match"};
 if(pool.length!==1)return {reason:"ambiguous_independent_event"};
 const g=pool[0];
 if(sport==="NHL"&&/^202\d0[123]\d{4}$/.test(String(r.gameExternalId??""))&&String(r.gameExternalId)!==g.gameId)
  return {reason:"external_game_id_conflict"};
 return {g,startMatch:g.start===start?"exact_start":"same_teams_start_within_15m"};
}

const isCombo=(r,sc)=>r.combo===true||r.eventType==="combo"||String(r.player??"").includes(" + ")||sc.market.endsWith("_combo");
function nflAnchors(rows,games){
 const index=new Map(), people=new Map();
 for(const r of rows){
  const sc=scope("NFL",r);
  if(isCombo(r,sc))continue;
  const hit=matchGame("NFL",r,games);
  if(!hit.g)continue;
  for(const k of refs(r)){
   if(!index.has(k))index.set(k,{games:new Map(),people:new Map(),teams:new Set()});
   const a=index.get(k);
   // Even near-start neighbors can contradict the external namespace, but cannot verify it.
   a.games.set(hit.g.gameId,hit.g);
   if(hit.startMatch!=="exact_start"||!id(r.providerPlayerId)||!name(r.player))continue;
   const side=team("NFL",r.team);
   a.teams.add(side);
   const pi=r.providerPlayerId;
   if(!a.people.has(pi))a.people.set(pi,new Set());
   a.people.get(pi).add(JSON.stringify([side,name(r.player)]));
  }
 }
 for(const [k,a] of index){
  if(a.games.size!==1||a.teams.size!==2||[...a.people.values()].some(x=>x.size!==1)||a.people.size<2)continue;
  people.set(k,{game:[...a.games.values()][0],people:a.people});
 }
 return people;
}
function refs(r){
 return [["provider",r.providerGameId],["external",r.gameExternalId]]
  .filter(([,v])=>typeof v==="string"&&v.trim()!==""||Number.isSafeInteger(v)&&v>0)
  .map(([ns,v])=>ns+":"+String(v).trim());
}
function unmatchedNfl(r,sc,index){
 const combo=isCombo(r,sc);
 const supplied=refs(r);
 const anchors=supplied.map(k=>index.get(k)).filter(Boolean);
 const games=new Set(anchors.map(a=>a.game.gameId));
 if(!supplied.length)return {reason:combo?"combo_no_shared_event_reference":"event_reference_missing"};
 if(games.size>1)return {reason:combo?"combo_shared_event_references_conflict":"archived_event_references_conflict"};
 const agreeing=anchors.filter(a=>a.game.start===clock(r.eventStartsAt));
 if(agreeing.length===0)return {reason:combo?"combo_no_time_corroborated_reference":"no_time_corroborated_event_reference"};
 if(combo)return {reason:"combo_shared_event_only_components_unverified"};
 const hits=agreeing.map(a=>a.people.get(r.providerPlayerId));
 if(hits.some(x=>!x||x.size!==1)||!name(r.player))return {reason:"reference_without_same_player_anchor"};
 const identities=new Set(hits.flatMap(x=>[...x]));
 if(identities.size!==1)return {reason:"conflicting_player_anchors"};
 const [t,n]=JSON.parse([...identities][0]);
 const g=agreeing[0].game, opp=g.h===t?g.a:g.h;
 if(n!==name(r.player)||r.team!=null&&team("NFL",r.team)!==t||
  r.opponent!=null&&team("NFL",r.opponent)!==opp)return {reason:"archived_team_or_name_conflict"};
 return {reason:"recovered_same_player_and_exact_event",g,t,opp};
}

function nhlBox(g,box,pbp){
 if(String(box?.id)!==g.gameId||!["FINAL","OFF"].includes(box.gameState)||
  box.homeTeam?.abbrev!==g.h||box.awayTeam?.abbrev!==g.a)throw Error("final_nhl_box_mismatch");
 const roster=new Map();
 if(String(pbp?.id)===g.gameId&&["FINAL","OFF"].includes(pbp.gameState))
  for(const v of pbp.rosterSpots??[]){
   const t= v.teamId===box.homeTeam?.id?g.h:v.teamId===box.awayTeam?.id?g.a:null;
   if(t&&id(v.firstName?.default)&&id(v.lastName?.default))roster.set(v.playerId,{team:t,name:v.firstName.default+" "+v.lastName.default});
  }
 return normalizeBoxscore(box).map(p=>{
  const entry=roster.get(p.playerId);
  const actualName=entry?.team===p.team?entry.name:typeof p.name==="string"&&/^\p{L}{2,}\s/u.test(p.name)?p.name:null;
  const played=isNumber(p.timeOnIceSeconds)&&p.timeOnIceSeconds>0;
  return {playerId:String(p.playerId),team:p.team,name:actualName,played,stats:p};
 });
}

function nflBox(g,doc){
 const h=doc?.header?.competitions?.length===1?doc.header.competitions[0]:null;
 if(String(h?.id)!==g.gameId||h?.status?.type?.name!=="STATUS_FINAL"||h.status.type.completed!==true||
    !Array.isArray(doc.boxscore?.players))throw Error("final_espn_box_mismatch");
 const players=new Map();
 for(const group of doc.boxscore.players){
  const t=team("NFL",group.team?.abbreviation);
  if(t!==g.h&&t!==g.a)continue;
  for(const block of group.statistics??[]){
   const cat=String(block.name??"").toLowerCase();
   if(!Array.isArray(block.labels))continue;
   for(const row of block.athletes??[]){
    const a=row.athlete, playerId=String(a?.id??"");
    if(!/^\d+$/.test(playerId)||!id(a?.displayName))continue;
    if(!players.has(playerId))players.set(playerId,{playerId,team:t,name:a.displayName,played:true,stats:{},invalid:new Set()});
    const dest=players.get(playerId);
    if(dest.team!==t||name(dest.name)!==name(a.displayName)){dest.played=false;continue;}
    if(!Object.hasOwn(NFL_FIELDS,cat))continue;
    for(const [market,[label,part]] of Object.entries(NFL_FIELDS[cat])){
     const pos=block.labels.indexOf(label);
     if(pos===-1||block.labels.lastIndexOf(label)!==pos)continue;
     const val=row.stats?.[pos];
     const value=part===undefined?numeric(val):typeof val==="string"&&/^\d+\/\d+$/.test(val)?numeric(val.split("/")[part]):null;
     if(value===null)continue;
     if(Object.hasOwn(dest.stats,market)&&dest.stats[market]!==value)dest.invalid.add(market);
     dest.stats[market]=value;
    }
   }
  }
 }
 for(const p of players.values())for(const k of p.invalid)delete p.stats[k];
 return [...players.values()];
}

function classifyArchivedLine(r,sc,event,observed){
 const eventAt=clock(r.eventStartsAt),updated=clock(r.lineUpdatedAt);
 if(!(Number.isFinite(eventAt)&&Number.isFinite(observed)&&eventAt>observed&&
    (!event.g||event.g.start>observed)&&r.status==="pre_game"&&r.isLive===false&&r.inGame===false))
  return {reason:"not_observed_pregame"};
 if(isCombo(r,sc))return {reason:"components_unverified"};
 if(!event.g)return {reason:"no_independent_event_match"};
 if(!id(r.providerPlayerId)||!name(r.player)||!isNumber(r.line)||!id(r.market)||
    !id(r.period))return {reason:"missing_original_scope_or_line"};
 if(!(Number.isFinite(updated)&&updated<=observed))return {reason:"invalid_line_update_clock"};
 const sides=offeredSides(r.tier,r.offeredWagerTypes);
 if(!sides.length)return {reason:"offered_side_or_tier_unverified"};
 return {tier:r.tier.toLowerCase(),sides:sides.length};
}
const emptyLines=()=>({timestampedIndividualPartnerLines:0,supportedStatScope:0,byTier:{},
 sourceOfferedSides:0,twoSidedRows:0,excluded:{},authenticatedNativeAppLinesVerified:0,
 observedOpenOrCloseVerified:0});
function recordLine(out,r,sc,event,observed){
 const x=classifyArchivedLine(r,sc,event,observed);
 if(x.reason){inc(out.excluded,x.reason);return;}
 out.timestampedIndividualPartnerLines++;inc(out.byTier,x.tier);out.sourceOfferedSides+=x.sides;
 if(x.sides===2)out.twoSidedRows++;
 if(sc.supported)out.supportedStatScope++;
}

const emptyStats=()=>({rawRows:0,archivedLines:emptyLines(),acceptedPregameRows:0,recognizedMarketRows:0,fullGameSupportedRows:0,
 eventMatched:0,eventMatchMethods:{},archivedRowsWithKnownFinal:0,finalEventRows:0,pendingRows:0,eventMatchedGames:0,matchedFinalGames:0,
 boxscoresRead:0,eligiblePlayerMatches:0,exactStatMatches:0,outcome:{higher:0,equal:0,lower:0},
 offeredSideResults:{higher_won:0,lower_won:0,side_equal:0,higher_lost:0,lower_lost:0},
 reason:{},byPeriod:{},byMarket:{},statMatchesByMarket:{},captureFieldFormats:{eventStart:{},lineUpdated:{},displayBoardTime:{}},nflUnmatchedCrosswalk:{},capturedEventDays:{},requests:{schedules:0,boxes:0,identityReports:0},sourceFailures:0});
async function auditSport(sport,doc,{get,now}){
 const out=emptyStats(),u=clock(doc.capturedAt),asOf=clock(now),games=new Map(),missingDays=new Set(),groups=new Map();
 const days=new Set();
 const zon=sport==="NHL"?"America/Los_Angeles":"America/New_York";
 for(const r of doc.rows){
  const t=clock(r.eventStartsAt);
  if(Number.isFinite(t)){
   const d=dateFor(t,zon);days.add(d);inc(out.capturedEventDays,d);
  }
 }
 const bounded=[...days].sort().slice(0,14);
 for(const d of days)if(!bounded.includes(d))missingDays.add(d);
 await Promise.all(bounded.map(async d=>{
  out.requests.schedules++;
  try{
   const url=sport==="NHL"?nhlApi+"schedule/"+d:espnApi+"scoreboard?dates="+d.replace(/-/g,"")+"&limit=100";
   const source=schedule(sport,await get(url));
   for(const [k,v] of source) {
    if(!games.has(k))games.set(k,v);
    else if(JSON.stringify(games.get(k))!==JSON.stringify(v))groups.set(k,"conflict");
   }
  }catch{missingDays.add(d);out.sourceFailures++;}
 }));
 for(const k of groups.keys())games.delete(k);
 const eventIDs=new Set(),finalIDs=new Set(),records=[];
 const anchors=sport==="NFL"?nflAnchors(doc.rows,games):null;
 for(let r of doc.rows){
  out.rawRows++;
  inc(out.captureFieldFormats.eventStart,clockKind(r.eventStartsAt));
  inc(out.captureFieldFormats.lineUpdated,clockKind(r.lineUpdatedAt));
  inc(out.captureFieldFormats.displayBoardTime,clockKind(r.boardTime));
  const sc=scope(sport,r);
  inc(out.byPeriod,sc.period);inc(out.byMarket,sc.market);
  if(sc.market!=="unknown")out.recognizedMarketRows++;
  if(sc.supported)out.fullGameSupportedRows++;
  let event=matchGame(sport,r,games);
  if(sport==="NFL"&&!event.g){
   const x=unmatchedNfl(r,sc,anchors);
   inc(out.nflUnmatchedCrosswalk,x.reason);
   if(x.g&&event.reason==="missing_event_team_or_start"){
    r={...r,team:x.t,opponent:x.opp};
    event={g:x.g,startMatch:"exact_start_with_corroborated_archive_references"};
   }
  }
  if(event.g){out.eventMatched++;eventIDs.add(event.g.gameId);inc(out.eventMatchMethods,event.startMatch);
   if(event.g.final&&event.g.start<asOf)out.archivedRowsWithKnownFinal++;}
  recordLine(out.archivedLines,r,sc,event,u);
  const ts=clock(r.eventStartsAt),day=Number.isFinite(ts)?dateFor(ts,zon):null;
  const eligible=r.status==="pre_game"&&r.isLive===false&&r.inGame===false&&u<ts&&(!event.g||u<event.g.start);
  if(!eligible){
   inc(out.reason,!Number.isFinite(ts)?"invalid_event_clock":u>=Math.min(ts,event.g?.start??ts)?"already_started_at_capture":"not_partner_pregame");continue;
  }
  out.acceptedPregameRows++;
  if(!event.g){
   inc(out.reason,missingDays.has(day)?"schedule_unavailable_or_outside_bound":event.reason);continue;
  }
  if(!event.g.final||!(event.g.start<asOf)){
   out.pendingRows++;inc(out.reason,event.g.start>=asOf?"scheduled_not_started":"not_confirmed_final");continue;
  }
  out.finalEventRows++;finalIDs.add(event.g.gameId);
  if(isCombo(r,sc)){inc(out.reason,"combo_not_supported");continue;}
  if(sc.period!=="full_game"){inc(out.reason,"period_result_not_supported");continue;}
  if(!sc.supported){inc(out.reason,"exact_market_stat_not_supported");continue;}
  if(!id(r.providerPlayerId)||!name(r.player)||!isNumber(r.line)||
    !Number.isFinite(clock(r.lineUpdatedAt))||clock(r.lineUpdatedAt)>u||
    !offeredSides(r.tier,r.offeredWagerTypes).length){inc(out.reason,"offer_identity_direction_line_or_clock_missing");continue;}
  records.push({r,g:event.g,sc});
 }
 out.eventMatchedGames=eventIDs.size;out.matchedFinalGames=finalIDs.size;
 const requested=new Map(); for(const x of records)requested.set(x.g.gameId,x.g);
 const boxes=new Map();
 for(const g of [...requested.values()].slice(0,30)){
  out.requests.boxes++;
  try{
   if(sport==="NHL"){
    const box=await get(nhlApi+"gamecenter/"+g.gameId+"/boxscore");
    let pbp=null;out.requests.identityReports++;
    try{pbp=await get(nhlApi+"gamecenter/"+g.gameId+"/play-by-play");}catch{out.sourceFailures++;}
    boxes.set(g.gameId,nhlBox(g,box,pbp));
   }else boxes.set(g.gameId,nflBox(g,await get(espnApi+"summary?event="+g.gameId)));
   out.boxscoresRead++;
  }catch{out.sourceFailures++;}
 }
 const binding=new Map(), conflicts=new Set(),pre=[];
 for(const x of records){
  const {r,g}=x,list=boxes.get(g.gameId);
  if(!list){inc(out.reason,"independent_final_box_unavailable");continue;}
  const names=list.filter(p=>p.team===team(sport,r.team)&&name(p.name)===name(r.player));
  if(names.length!==1){inc(out.reason,names.length>1?"ambiguous_official_player":"no_exact_final_player_name");continue;}
  const b=r.providerPlayerId+"|"+g.gameId;
  if(binding.has(b)&&binding.get(b)!==names[0].playerId)conflicts.add(b);
  binding.set(b,names[0].playerId);pre.push({...x,p:names[0],b});
 }
 for(const {r,p,sc,b} of pre){
  if(conflicts.has(b)){inc(out.reason,"conflicting_partner_player_identity");continue;}
  if(!p.played){inc(out.reason,"participation_not_verified");continue;}
  out.eligiblePlayerMatches++;
  const value=p.stats[sc.market];
  if(!isNumber(value)){inc(out.reason,"exact_stat_missing_no_zero_inference");continue;}
  const result=value>r.line?"higher":value<r.line?"lower":"equal";
  out.exactStatMatches++;inc(out.outcome,result);inc(out.statMatchesByMarket,sc.market);
  for(const side of offeredSides(r.tier,r.offeredWagerTypes)){
   const k=side.toLowerCase();inc(out.offeredSideResults,result==="equal"?"side_equal":k+(k===result?"_won":"_lost"));
  }
 }
 if(Object.values(out.reason).reduce((a,b)=>a+b,0)+out.exactStatMatches!==out.rawRows)throw Error("audit_row_accounting_mismatch");
 if(Object.values(out.archivedLines.excluded).reduce((a,b)=>a+b,0)+out.archivedLines.timestampedIndividualPartnerLines!==out.rawRows)throw Error("line_row_accounting_mismatch");
 return out;
}

async function fetchJson(url){
 const response=await fetch(url,{method:"GET",redirect:"error",headers:{accept:"application/json","user-agent":"Independent-Stat-Audit/1.0"},signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error("public_result_http_error");
 return response.json();
}
async function run(env,{make=makeArchive,get=fetchJson,now=new Date().toISOString()}={}){
 const r={kind:"nov29_partner_independent_finals_v1",captureDate:DAY,slot:SLOT,asOf:now,
  rawRowsPublished:0,newPartnerRequests:0,paidOddsRequests:0,r2Writes:0,
  authenticatedNativeAppOffersVerified:false,platformSettlementVerified:false,modelPromoted:false,
  resultSources:{NHL:"NHL Gamecenter official",NFL:"ESPN independent published NFL scoreboard and boxscore, not official league settlement"},
  sports:{}};
 let a;
 try{a=make({account:env.MORNING_R2_ACCOUNT_ID,bucket:env.MORNING_R2_BUCKET,access:env.MORNING_R2_ACCESS_KEY_ID,secret:env.MORNING_R2_SECRET_ACCESS_KEY});}
 catch{r.sports={NHL:{status:"restricted_r2_configuration_unavailable"},NFL:{status:"restricted_r2_configuration_unavailable"}};return r;}
 await Promise.all(Object.entries(RECEIPTS).map(async ([sport,expected])=>{
  let bytes,doc;
  try{bytes=await a.read("morning/"+DAY+"/"+SLOT+"/partner-prizepicks/"+sport+".json");}
  catch{r.sports[sport]={status:"restricted_r2_read_failed"};return;}
  try{doc=decode(bytes,sport,expected);}
  catch{r.sports[sport]={status:"capture_digest_or_contract_failed"};return;}
  r.sports[sport]={status:"restricted_snapshot_audited",sha256:expected.sha256,observedAt:doc.capturedAt,
   ...await auditSport(sport,doc,{get,now})};
 }));
 return r;
}
if(require.main===module)run(process.env).then(r=>{
 process.stdout.write(JSON.stringify(r,null,2)+"\n");
 if(Object.values(r.sports).some(x=>x.status!=="restricted_snapshot_audited"))process.exitCode=1;
}).catch(()=>{console.error("Count-only partner archive audit failed closed.");process.exitCode=1;});
module.exports={decode,clock,schedule,scope,matchGame,nhlBox,nflBox,nflAnchors,unmatchedNfl,classifyArchivedLine,auditSport,run};
