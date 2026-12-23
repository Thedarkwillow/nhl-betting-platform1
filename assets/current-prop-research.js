(function(root){
"use strict";
const SPORTS=new Set(["NBA","NHL","NFL","CS2","VALORANT","DOTA2","LOL","COD"]);
const BOOKS=new Set(["PrizePicks","Underdog"]);
const ESP=new Set(["CS2","VALORANT","DOTA2","LOL","COD"]);
const SIDES=new Set(["higher","lower"]);
const id=x=>typeof x==="string"&&x.trim()===x&&x.length>0&&x.length<=160;
const num=Number.isFinite;
const time=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(x)?Date.parse(x):NaN;
// [native statistic, workload statistic(s), unit, opponent cohort]
const NFL_STATS=Object.freeze({
 passing_attempts:["attempts","attempts","pass attempt","all_passers"],
 passing_completions:["completions","attempts","pass attempt","all_passers"],
 passing_yards:["passing_yards","attempts","pass attempt","all_passers"],
 passing_touchdowns:["passing_tds","attempts","pass attempt","all_passers"],
 interceptions_thrown:["passing_interceptions","attempts","pass attempt","all_passers"],
 rushing_attempts:["carries","carries","carry","all_rushers"],
 rushing_yards:["rushing_yards","carries","carry","all_rushers"],
 rushing_touchdowns:["rushing_tds","carries","carry","all_rushers"],
 receptions:["receptions","targets","target","all_targeted_receivers"],
 receiving_targets:["targets","targets","target","all_targeted_receivers"],
 receiving_yards:["receiving_yards","targets","target","all_targeted_receivers"],
 receiving_touchdowns:["receiving_tds","targets","target","all_targeted_receivers"],
 fg_attempts:["fg_att","fg_att","field-goal attempt","all_field_goal_kickers"],
 fg_made:["fg_made","fg_att","field-goal attempt","all_field_goal_kickers"],
 pat_attempts:["pat_att","pat_att","extra-point kick attempt","all_extra_point_kickers"],
 pat_made:["pat_made","pat_att","extra-point kick attempt","all_extra_point_kickers"],
 kicking_points:["kicking_points","fg_att+pat_att","placekick attempt","all_placekickers"]
});
function nflScope(r){
 if(r?.sport!=="NFL"||r.period!=="full_game"||!Object.hasOwn(NFL_STATS,r.market))return null;
 const rulesId=r.market==="rushing_yards"?"nfl_full_rush_yards_v1":"nfl_full_stat_"+r.market+"_v1";
 return {sport:"NFL",market:r.market,period:"full_game",rulesId};
}
function usesNativeNFL(r){
 const sc=nflScope(r);
 return sc&&r.rulesId===sc.rulesId&&r.segment==null;
}
const approvedSource=s=>id(s)&&!/pick\s*finder|\boutlier(?:\.bet)?\b/i.test(s);
const key=(...a)=>JSON.stringify(a);
const list=x=>Array.isArray(x)?x:[];
function scope(r){
 if(!SPORTS.has(r?.sport)||![r.market,r.period,r.rulesId].every(id))return null;
 const a=[r.sport,r.market,r.period,r.rulesId],s=r.segment;
 if(!ESP.has(r.sport))return s==null?key(...a):null;
 if(!s||!["map","map_span","mode","series"].includes(s.kind)||!id(s.ordinalScope)||
  (s.map!=null&&!id(s.map))||(s.mode!=null&&!id(s.mode))||(s.edition!=null&&!id(s.edition)))return null;
 if(r.sport==="COD"&&["map","mode"].includes(s.kind)&&!id(s.mode))return null;
 if(s.kind==="mode"&&!id(s.mode))return null;
 return key(...a,s.kind,s.ordinalScope,s.map??null,s.mode??null,s.edition??null);
}
function aggregate(rows,line){
 const d={higher:0,tie:0,lower:0,dnp:0,missing:0,played:0,observed:rows.length};
 let sum=0;
 for(const r of rows){
  if(r.status!=="played"){d[r.status]++;continue;}
  d.played++;sum+=r.value;
  d[r.value>line?"higher":r.value<line?"lower":"tie"]++;
 }
 return {...d,higherShare:d.played?d.higher/d.played:null,lowerShare:d.played?d.lower/d.played:null,
  mean:d.played?sum/d.played:null};
}
function group(map,k,v){if(!map.has(k))map.set(k,[]);map.get(k).push(v);}
function unique(groups,signature){
 const index=new Map();let conflicts=0;
 for(const [k,rows] of groups){
  if(new Set(rows.map(signature)).size!==1){conflicts++;continue;}
  index.set(k,rows.reduce((a,b)=>time(a.availableAt)<=time(b.availableAt)?a:b));
 }
 return {index,conflicts};
}
const hasSegId=r=>!ESP.has(r.sport)||id(r.segment?.id);
function histories(rows,t){
 const groups=new Map();let rejected=0;
 for(const r of list(rows)){
  if(!(scope(r)&&hasSegId(r)&&approvedSource(r.source)&&[r.playerId,r.eventId,r.opponent,r.season].every(id)&&
   time(r.eventAt)<time(r.availableAt)&&time(r.availableAt)<=t&&["played","dnp","missing"].includes(r.status)&&
   (r.status==="played"?num(r.value):r.value==null)&&
   (r.venue==null||["home","away","neutral","unknown"].includes(r.venue)))){
   rejected++;continue;
  }
  group(groups,key(scope(r),r.playerId,r.eventId,r.segment?.id??null),r);
 }
 const {index,conflicts}=unique(groups,r=>key(r.status,r.value,r.season,r.opponent,r.venue??"unknown",time(r.eventAt),
   r.workload?.metric??null,r.workload?.value??null,r.workload?.unit??null));
 const perPlayer=new Map();
 for(const r of index.values())group(perPlayer,key(scope(r),r.playerId),r);
 return {perPlayer,rejected,conflicts};
}
function defenseIndex(rows,t){
 const groups=new Map();let rejected=0;
 for(const r of list(rows)){
  if(!(scope(r)&&hasSegId(r)&&approvedSource(r.source)&&[r.defense,r.eventId,r.role,r.season].every(id)&&
    time(r.eventAt)<time(r.availableAt)&&time(r.availableAt)<=t&&num(r.allowed)&&
    (r.opportunities==null||(num(r.opportunities)&&r.opportunities>=0&&id(r.opportunityUnit))))){rejected++;continue;}
  group(groups,key(scope(r),r.defense,r.role,r.eventId,r.segment?.id??null),r);
 }
 const {index,conflicts}=unique(groups,r=>key(r.allowed,r.opportunities??null,r.opportunityUnit??null,r.season,time(r.eventAt)));
 const byDefense=new Map();
 for(const r of index.values())group(byDefense,key(scope(r),r.defense,r.role),r);
 return {byDefense,rejected,conflicts};
}
// Research-only identity resolution. Exact normalized name/handle, paired
// teams, event clock and the event-scoped independent roster must all agree.
const identityKey=(sport,x,team=false)=>{
 if(!id(x))return "";
 if(ESP.has(sport)&&!team)return x.normalize("NFC").toLowerCase();
 return x.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
};
// Explicit league-code aliases only; never infer a team from player history or change the clock.
const teamIdentityKey=(sport,x)=>{const n=identityKey(sport,x,true);return ({NFL:{jac:"jax",la:"lar",wsh:"was",az:"ari"},NBA:{ny:"nyk",gs:"gsw",no:"nop",sa:"sas",utah:"uta",la:"lac",wsh:"was",pho:"phx",brk:"bkn"},
 // NHL: the verified aliases of config/team-identity-registry.json (ESPN and sportsbook codes).
 NHL:{la:"lak",nj:"njd",sj:"sjs",tb:"tbl",utah:"uta",mon:"mtl",nas:"nsh",was:"wsh",cls:"cbj",veg:"vgk"}})[sport]?.[n]??n;};
const jersey=x=>/^(?:0|00|[1-9][0-9]?)$/.test(String(x))?String(x):null;
const position=(sport,x)=>{
 const n=identityKey(sport,x,true);
 return ({NFL:{hb:"rb",saf:"s",pk:"k"},NHL:{leftwing:"lw",rightwing:"rw",center:"c",goalie:"g",defense:"d",l:"lw",r:"rw",forward:"f"}})[sport]?.[n]??n;
};
// Adjacent labels (used only with an exact jersey match): NHL forwards; NBA guard/wing/forward/center neighbours.
function adjacentPosition(sport,a,b){
 const one=position(sport,a),two=position(sport,b);if(!one||!two)return false;
 if(sport==="NHL"){const f=["c","lw","rw","f","w"];return f.includes(one)&&f.includes(two);}
 if(sport==="NBA"){const rank={pg:0,g:0.5,sg:1,gf:1.5,fg:1.5,sf:2,f:2.5,pf:3,fc:3.5,cf:3.5,c:4};return one in rank&&two in rank&&Math.abs(rank[one]-rank[two])<=1.5;}
 return false;
}
function matchingPosition(sport,a,b){
 const one=position(sport,a),two=position(sport,b);
 if(!one||!two)return false;
 if(sport==="NFL"){
  const families={dl:["de","dt","nt"],lb:["olb","ilb","mlb"],db:["cb","s","fs","ss"]};
  if((Object.hasOwn(families,one)&&families[one].includes(two))||(Object.hasOwn(families,two)&&families[two].includes(one)))return true;
 }
 if(sport==="NBA"){
  const family={pg:"g",sg:"g",sf:"f",pf:"f"};
  if((Object.hasOwn(family,one)&&family[one]===two)||(Object.hasOwn(family,two)&&family[two]===one))return true;
  const groups={g:["g"],f:["f"],c:["c"],gf:["g","f"],fg:["g","f"],fc:["f","c"],cf:["f","c"]};
  if(Object.hasOwn(groups,one)&&Object.hasOwn(groups,two)){
   const [x,y]=[groups[one],groups[two]].sort((a,b)=>a.length-b.length);
   return x.every(pos=>y.includes(pos));
  }
 }
 // The league roster records C/L/R while the partner may say only F.
 // This confirms a compatible category, not an exact line or ice-time role.
 const forwards=new Set(["c","lw","rw"]);
 return one===two||sport==="NHL"&&(one==="f"&&forwards.has(two)||two==="f"&&forwards.has(one));
}
// NFL only: sources disagree on whether a name carries its generational suffix ("Jr.", "III").
// The suffix must be a separate last word after at least a first name and a surname.
const suffixParts=x=>{const m=/^(\S+\s.*?)[\s,]+(jr|sr|ii|iii|iv|v)\.?$/i.exec(String(x??"").trim());return m?{base:m[1],suffix:m[2].toLowerCase()}:{base:String(x??""),suffix:null};};
// Roster rows on the offer's own team whose name is the same once the suffix is removed.
// Used only when no exact name is listed. One side must write the suffix and the other must not
// (Jr. never matches Sr.), and jersey and position must both be present and agree on a single player.
function suffixRows(sport,o,roster,team){
 if(sport!=="NFL")return [];
 const mine=suffixParts(o.player),base=identityKey(sport,mine.base);
 if(!base)return [];
 const rows=roster.filter(p=>p.team===team&&id(p.playerId)&&id(p.name)&&identityKey(sport,suffixParts(p.name).base)===base);
 return rows.length&&new Set(rows.map(p=>p.playerId)).size===1&&rows.every(p=>(mine.suffix===null)!==(suffixParts(p.name).suffix===null)&&
   jersey(o.jersey)!==null&&jersey(o.jersey)===jersey(p.jersey)&&matchingPosition(sport,o.position,p.position))?rows:[];
}
const wantsIdentity=o=>o?.identityMatch==="name_team"||!id(o?.playerId)||!id(o?.eventId);
function identityIndex(inputs,at){
 if(inputs==null)return new Map();
 if(!Array.isArray(inputs)||inputs.length>2000)throw Error("Invalid research identity inputs.");
 const index=new Map();
 let rosterRows=0;
 for(const ev of inputs){
  if(!SPORTS.has(ev?.sport)||!id(ev.eventId)||!approvedSource(ev.source)||!Array.isArray(ev.teams)||ev.teams.length!==2||
    !Array.isArray(ev.roster)||ev.roster.length>250||!(time(ev.observedAt)<=at&&at<time(ev.startAt)))continue;
  rosterRows+=ev.roster.length;
  if(rosterRows>70000)throw Error("Too many research roster rows.");
  const bt=t=>id(t?.code)&&[t.code,...list(t.aliases)].slice(0,16).map(x=>teamIdentityKey(ev.sport,x)).filter(Boolean);
  const [a,b]=ev.teams.map(bt);
  if(!a?.length||!b?.length||a.some(x=>b.includes(x)))continue;
  const roster=new Map();
  for(const p of ev.roster){
   if(!id(p?.playerId)||!id(p.name)||!ev.teams.some(t=>t.code===p.team))continue;
   if(ESP.has(ev.sport)&&p.matchRoster!==true)continue;
   group(roster,key(p.team,identityKey(ev.sport,p.name)),p);
  }
  group(index,ev.sport,{ev,a,b,roster});
 }
 return index;
}
// NBA only: PrizePicks lists some markets of a game exactly 10 minutes after its scheduled start.
// Used only when no event has the offer's exact start. Every usable snapshot of that event must agree on the
// scheduled start, so a rescheduled game never matches through an older snapshot.
const NBA_LISTED_DELAY=10*60000;
function tenMinuteEvents(o,pair){
 if(o.sport!=="NBA")return [];
 const hit=pair.filter(({ev})=>time(ev.startAt)===time(o.startAt)-NBA_LISTED_DELAY),ids=new Set(hit.map(({ev})=>ev.eventId));
 return pair.some(({ev})=>ids.has(ev.eventId)&&time(ev.startAt)!==time(o.startAt)-NBA_LISTED_DELAY)?[]:hit;
}
function resolveIdentity(o,index){
 if(!wantsIdentity(o))return {offer:o};
 if(!id(o?.player)||!id(o.team)||!id(o.opponent)||
   !Number.isFinite(time(o.startAt))||!Number.isFinite(time(o.observedAt)))
  return {status:"identity_offer_context_missing"};
 const t=teamIdentityKey(o.sport,o.team),v=teamIdentityKey(o.sport,o.opponent), seen=time(o.observedAt);
 const pair=list(index.get(o.sport)).filter(({ev,a,b})=>
   time(ev.observedAt)<=seen&&seen-time(ev.observedAt)<=36*3600000&&
   ((a.includes(t)&&b.includes(v))||(a.includes(v)&&b.includes(t))));
 const sameStart=pair.filter(({ev})=>time(ev.startAt)===time(o.startAt));
 const events=sameStart.length?sameStart:tenMinuteEvents(o,pair),listedLate=!sameStart.length&&events.length>0;
 const byEvent=new Map();
 for(const e of events)group(byEvent,e.ev.eventId,e);
 if(!events.length)return {status:"identity_event_not_matched"};
 if(byEvent.size!==1)return {status:"identity_event_ambiguous"};
 if(id(o.eventId)&&o.eventId!==events[0].ev.eventId)
  return {status:"identity_supplied_event_conflict"};
 const freshest=Math.max(...events.map(x=>time(x.ev.observedAt)));
 const found=new Map();
 for(const {ev,a,roster} of events.filter(x=>time(x.ev.observedAt)===freshest)){
  const [own,opp]=a.includes(t)?ev.teams:[ev.teams[1],ev.teams[0]];
  const name=identityKey(o.sport,o.player);
  const exact=list(roster.get(key(own.code,name)));
  const rows=exact.length?exact:suffixRows(o.sport,o,ev.roster,own.code),suffixOnly=!exact.length&&rows.length>0;
  // Position labels differ between sources for the same player (NHL forwards C/LW/RW; NBA adjacent G/F/C labels).
  // Such a difference is tolerated only when both sides carry the same exact jersey number on the same team.
  const sameJersey=p=>jersey(o.jersey)!==null&&jersey(o.jersey)===jersey(p.jersey);
  const candidates=rows.filter(p=>
    (o.jersey==null||jersey(o.jersey)!==null&&(p.jersey==null||jersey(o.jersey)===jersey(p.jersey)))&&
    (o.position==null||position(o.sport,o.position)!==""&&(!p.position||matchingPosition(o.sport,o.position,p.position)||sameJersey(p)&&adjacentPosition(o.sport,o.position,p.position))));
  // Do not use a supplied canonical ID or an expected position to resolve
  // conflicting current roster claims from two different snapshots.
  const sig=key(own.code,opp.code,rows.map(p=>key(p.playerId,jersey(p.jersey),position(o.sport,p.position))).sort());
  if(!found.has(sig))found.set(sig,{ev,own,opp,rows,candidates,suffixOnly});
 }
 if(found.size!==1)return {status:"identity_roster_evidence_conflict"};
 const {ev,own,opp,rows,candidates,suffixOnly}=found.values().next().value;
 if(!rows.length)return {status:"identity_player_not_matched"};
 if(!candidates.length)return {status:"identity_roster_fields_conflict"};
 const ids=new Set(candidates.map(p=>p.playerId));
 if(ids.size!==1)return {status:"identity_player_ambiguous"};
 const playerId=ids.values().next().value;
 const playerRows=rows.filter(p=>p.playerId===playerId);
 if(new Set(playerRows.map(p=>key(jersey(p.jersey),position(o.sport,p.position)))).size!==1)
  return {status:"identity_roster_evidence_conflict"};
 const player=playerRows[0];
 const jerseyMatched=o.jersey!=null&&jersey(o.jersey)===jersey(player.jersey);
 const positionMatched=o.position!=null&&matchingPosition(o.sport,o.position,player.position);
 if(id(o.playerId)&&o.playerId!==playerId)return {status:"identity_supplied_player_conflict"};
 // A late-listed offer takes the scheduled start, so every pregame cutoff uses the earlier clock; the listed start is kept.
 const clock=listedLate?{startAt:new Date(time(ev.startAt)).toISOString(),listedStartAt:o.startAt}:{};
 return {offer:{...o,...clock,playerId,eventId:ev.eventId,team:own.code,opponent:opp.code},
  evidence:{method:ESP.has(o.sport)?"exact_handle_match_roster":suffixOnly?"name_suffix_team_jersey_position_roster":jerseyMatched&&positionMatched?
    "name_team_jersey_position_roster":"name_team_roster",source:ev.source,observedAt:ev.observedAt,
    ...(listedLate?{startMatch:"nba_listed_ten_minutes_after_schedule"}:{}),
    jerseyMatched,positionMatched,researchOnly:true,operatorIdVerified:false,activeStatusVerified:false}};
}
function prepareIdentities(packet,at){
 const index=identityIndex(packet?.identityEvents,time(at));
 return list(packet?.offers).map(o=>resolveIdentity(o,index));
}
function validOffer(r,t){
 return scope(r)&&hasSegId(r)&&BOOKS.has(r.platform)&&approvedSource(r.source)&&
  ["operator_native","operator_partner","local_observation"].includes(r.sourceClass)&&
  [r.offerId,r.playerId,r.player,r.eventId,r.opponent,r.team].every(id)&&r.opponent!==r.team&&
  num(r.line)&&SIDES.has(r.side)&&id(r.tier)&&time(r.observedAt)<=t&&t<time(r.startAt)&&
  r.available===true;
}
function seasonLists(doc,sport){
 const v=doc?.[sport];
 if(!v||!Array.isArray(v.completed)||v.completed.length!==3||new Set(v.completed).size!==3||
  ![...v.completed,v.active].every(id)||v.completed.includes(v.active))return null;
 return v;
}
function nflTerms(nfl,offers){
 const scope=nflScope({sport:"NFL",market:nfl?.market,period:"full_game"});
 const seasons=seasonLists({NFL:nfl?.seasons},"NFL");
 if(!scope||!seasons||nfl.kind!=="current_prop_nfl_market_context_v1"||nfl.encoding!=="market_tuples_v1"||
    !Array.isArray(nfl.history)||!Array.isArray(nfl.defense)||nfl.history.length>40000||nfl.defense.length>5000||!Array.isArray(nfl.sources))
  throw Error("Invalid native NFL market data.");
 const [,metric,unit,role]=NFL_STATS[nfl.market], source="nflverse public NFL player game stats (CC BY 4.0)";
 const clocks=new Map(nfl.sources.map(x=>[String(x.season),x.availableAt]));
 const ids=new Set(offers.map(o=>o.playerId)), opponents=new Set(offers.map(o=>o.opponent));
 const history=nfl.history.filter(x=>ids.has(x[0])).map(([playerId,season,eventId,opponent,eventAt,value,opportunities,venue])=>({
  ...scope,source,playerId,season,eventId,opponent,eventAt,availableAt:clocks.get(season),status:"played",value,venue:venue??"unknown",
  workload:{metric:"recorded_"+metric.replaceAll("+","_plus_"),value:opportunities,unit}}));
 const defense=nfl.defense.filter(x=>opponents.has(x[0])).map(([defense,season,eventId,eventAt,allowed,opportunities])=>({
  ...scope,source,defense,role,season,eventId,eventAt,availableAt:clocks.get(season),allowed,opportunities,opportunityUnit:unit}));
 return {history,defense,seasons};
}
function describeDefense(rows,cutoff,seasons){
 const prior=list(rows).filter(r=>time(r.availableAt)<=cutoff&&(!seasons||[...seasons.completed,seasons.active].includes(r.season)));
 const a=prior.filter(r=>r.season===seasons?.active);
 const sample=a.length?a:prior;
 if(!sample.length)return null;
 const sum=sample.reduce((n,r)=>n+r.allowed,0);
 const units=new Set(sample.map(r=>r.opportunityUnit));
 const opportunity=units.size===1&&id(sample[0].opportunityUnit)&&sample.every(r=>num(r.opportunities))?
   sample.reduce((n,r)=>n+r.opportunities,0):null;
 return {sample:sample.length,seasons:[...new Set(sample.map(r=>r.season))],
  allowedPerSample:sum/sample.length,allowedPerOpportunity:opportunity>0?sum/opportunity:null,
  opportunityUnit:opportunity>0?sample[0].opportunityUnit:null};
}
function describeWorkload(rows){
 const recent=rows.slice(0,10).filter(r=>r.status==="played"&&id(r.workload?.metric)&&id(r.workload?.unit)&&
   num(r.workload?.value)&&r.workload.value>=0);
 if(!recent.length||new Set(recent.map(r=>key(r.workload.metric,r.workload.unit))).size!==1)return null;
 return {sample:recent.length,mean:recent.reduce((n,r)=>n+r.workload.value,0)/recent.length,
   metric:recent[0].workload.metric,unit:recent[0].workload.unit};
}
function currentStreak(rows,line){
 const first=rows[0];
 if(first?.status!=="played")return null;
 const side=r=>r.value>line?"higher":r.value<line?"lower":"tie";
 const outcome=side(first);
 let n=0;
 for(const r of rows){
  if(r.status!=="played"||side(r)!==outcome)break;
  n++;
 }
 return {outcome,n};
}
function workloadSplits(history,summary,line){
 if(!summary)return null;
 const same=r=>r.status==="played"&&r.workload?.unit===summary.unit&&r.workload?.metric===summary.metric&&
  num(r.workload.value)&&r.workload.value>=0;
 const known=history.filter(same),recent=history.slice(0,10).filter(same).map(r=>r.workload.value).sort((a,b)=>a-b);
 if(recent.length<4)return null;
 const mid=Math.floor(recent.length/2),at=recent.length%2?recent[mid]:(recent[mid-1]+recent[mid])/2;
 return {at,unit:summary.unit,known:known.length,below:aggregate(known.filter(r=>r.workload.value<at),line),
  atOrAbove:aggregate(known.filter(r=>r.workload.value>=at),line)};
}
function build(packet,at=new Date().toISOString()){
 const t=time(at);
 if(packet?.kind!=="current_prop_research_inputs_v1"||!Number.isFinite(t)||!Array.isArray(packet.offers)||packet.offers.length>20000||
   (packet.history!=null&&(!Array.isArray(packet.history)||packet.history.length>150000))||
   (packet.defense!=null&&(!Array.isArray(packet.defense)||packet.defense.length>75000)))throw Error("Invalid current prop research packet.");
 const h=histories(packet.history,t),d=defenseIndex(packet.defense,t);
 const profileCache=new Map(), rows=[],bookGroups=new Map();
 for(const [i,match] of prepareIdentities(packet,at).entries()){
  const r=match.offer??packet.offers[i];
  if(!match.offer||!validOffer(r,t)){rows.push({platform:BOOKS.has(r?.platform)?r.platform:null,
    player:id(r?.player)?r.player:null,offerId:id(r?.offerId)?r.offerId:null,status:match.status??"offer_scope_clock_or_availability_unverified"});continue;}
  const sc=scope(r),s=seasonLists(packet.seasons,r.sport),cutoff=t;
  const sameEvent=key(sc,r.playerId,r.eventId,r.team,r.opponent,time(r.startAt),r.segment?.id??null);
  const pk=key(sameEvent,r.line,cutoff,r.role??null);
  if(!profileCache.has(pk)){
   const history=list(h.perPlayer.get(key(sc,r.playerId))).filter(x=>time(x.availableAt)<=cutoff&&
     x.eventId!==r.eventId&&(!s||[...s.completed,s.active].includes(x.season)))
    .sort((x,y)=>time(y.eventAt)-time(x.eventAt)||x.eventId.localeCompare(y.eventId));
   const tags=s?[...s.completed,s.active]:[];
   const bySeason=tags.map(season=>({season,active:season===s.active,
     ...aggregate(history.filter(x=>x.season===season),r.line)}));
   const exactDefense=id(r.role)?describeDefense(d.byDefense.get(key(sc,r.opponent,r.role)),cutoff,s):null;
   const nativeRole=usesNativeNFL(r)?NFL_STATS[r.market][3]:null;
   const fallback=nativeRole?describeDefense(d.byDefense.get(key(sc,r.opponent,nativeRole)),cutoff,s):null;
   const defense=exactDefense?{...exactDefense,role:r.role}:fallback?{...fallback,role:nativeRole,marketCohortOnly:true}:null;
   const workload=describeWorkload(history);
   profileCache.set(pk,{completedSeasons:s?aggregate(history.filter(x=>s.completed.includes(x.season)),r.line):null,
    activeSeason:s?aggregate(history.filter(x=>x.season===s.active),r.line):null,
    bySeason,recent:[5,10,15,20].map(n=>({n,...aggregate(history.slice(0,n),r.line)})),
    headToHead:aggregate(history.filter(x=>x.opponent===r.opponent),r.line),
    venueSplits:Object.fromEntries(["home","away","neutral"].map(v=>[v,aggregate(history.filter(x=>x.venue===v),r.line)])),
    venueUnknown:history.filter(x=>!x.venue||x.venue==="unknown").length,
    streak:currentStreak(history,r.line),workloadSplits:workloadSplits(history,workload,r.line),defense,workload,
    missing:[!s?"three_completed_seasons_not_verified":null,!history.length?"no_exact_prior_history":null,
     !defense?"exact_opponent_role_context_missing":null,!workload?"historical_workload_missing":null].filter(Boolean),
    records:history.length,descriptionOnly:true});
  }
  const p=profileCache.get(pk);
  const row={platform:r.platform,source:r.source,sourceClass:r.sourceClass,offerId:r.offerId,sport:r.sport,player:r.player,
    side:r.side,market:r.market,period:r.period,tier:r.tier,line:r.line,opponent:r.opponent,role:r.role??null,
    observedAt:r.observedAt,profile:p,...(match.evidence?{identityEvidence:match.evidence}:{}),status:p.records?"historical_context_only":"awaiting_exact_history"};
  rows.push(row);if(!match.evidence)group(bookGroups,key(sameEvent,r.side,r.tier),row);
 }
 const crossApp=[];
 for(const a of bookGroups.values()){
  const pp=a.filter(x=>x.platform==="PrizePicks"),ud=a.filter(x=>x.platform==="Underdog");
  if(pp.length!==1||ud.length!==1||Math.abs(time(pp[0].observedAt)-time(ud[0].observedAt))>30*60000)continue;
  crossApp.push({player:pp[0].player,sport:pp[0].sport,market:pp[0].market,period:pp[0].period,side:pp[0].side,
   prizePicks:pp[0].line,underdog:ud[0].line,sameThreshold:pp[0].line===ud[0].line,
   bothNativeInputs:pp[0].sourceClass==="operator_native"&&ud[0].sourceClass==="operator_native",
   payoutComparable:false});
 }
 return {kind:"current_prop_research_report_v1",asOf:at,rows,crossApp,
   diagnostics:{historyRejected:h.rejected,historyConflicts:h.conflicts,defenseRejected:d.rejected,defenseConflicts:d.conflicts},
   historicalProbabilityClaimed:false,paidRequests:0};
}
const api={scope,aggregate,build,NFL_STATS,nflScope,usesNativeNFL,nflTerms,prepareIdentities,identityKey,position,jersey,matchingPosition,teamIdentityKey};
if(typeof module==="object"&&module.exports)module.exports=api;
const doc=root?.document, panel=doc?.getElementById("rp-current-line-research");
if(!panel)return;
const q=s=>panel.querySelector(s),picker=q("[data-current-card]"),file=q("[data-current-file]"),state=q("[data-current-status]"),
 detail=q("[data-current-detail]"),output=q("[data-current-counts]"),compare=q("[data-current-cross]");
let result, revision=0;
const fmt=n=>n==null?"—":Number(n).toFixed(2);
function render(table,data){
 const body=table.tBodies[0];body.replaceChildren();
 for(const row of data){
  const tr=doc.createElement("tr");
  row.forEach((x,i)=>{const cell=doc.createElement(i===0?"th":"td"); if(!i)cell.scope="row";cell.textContent=String(x);tr.append(cell);});
  body.append(tr);
 }
 table.hidden=!data.length;
}
const morning=q("[data-current-morning]"), morningState=q("[data-current-morning-status]");
if(morning&&morningState){
 const date=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"})
  .formatToParts(new Date()).filter(x=>x.type!=="literal").reduce((a,x)=>({...a,[x.type]:x.value}),{});
 const today=date.year+"-"+date.month+"-"+date.day, verified=new Map();
 for(const slot of ["06","09"]){
  const opt=doc.createElement("option");opt.value=slot;opt.textContent=slot==="06"?"6 AM Pacific":"9 AM Pacific";morning.append(opt);
 }
 function showMorning(){
  const slot=verified.get(morning.value);
  const joined=list(slot?.results).filter(r=>r.researchJoin).map(r=>r.platform+" "+r.sport+" "+r.researchJoin.matchedRows+"/"+r.researchJoin.sourceRows);
  morningState.textContent=slot?"Scheduled run "+slot.runId+" · "+today+" Pacific. "+(joined.length?"Research identity matches: "+joined.join(", ")+". ":"No verified player-level join reported. ")+"App availability is not verified.":
   "No verified scheduled report for this slot on "+today+" Pacific. This does not indicate an empty board.";
  render(q("[data-current-morning-counts]"),list(slot?.results).flatMap(r=>{
   const rows=list(r.categories), make=(market,period,offers,sides,status)=>[r.platform,r.sport,market,period,offers,sides,status.replaceAll("_"," ")];
   if(!rows.length)return [make("—","—",r.offers??"—","—",r.status)];
   return rows.map(m=>make(m.market??"Unresolved",m.period??"—",m.offers,m.sides,m.hasNativeNFLContext?
    "native NFL history available; identity join unverified":m.status==="mapped_scope"?"scope mapped; native history/matchup join unverified":m.status));
  }));
 }
 morning.addEventListener("change",showMorning);showMorning();
 root.fetch("./data/current-prop-morning-coverage.json",{cache:"no-cache"}).then(r=>r.ok?r.json():null).then(d=>{
  if(d?.kind!=="current_prop_morning_category_coverage_v1")return;
  for(const slot of list(d.slots))if(slot.date===today&&["06","09"].includes(slot.slot))verified.set(slot.slot,slot);
  if(verified.has("09"))morning.value="09";
  showMorning();
 }).catch(()=>{morningState.textContent="Scheduled reports could not be loaded.";});
}
const nativeStatus=q("[data-native-underdog-status]");
if(nativeStatus){
 root.fetch("./data/underdog-native-coverage.json",{cache:"no-cache"}).then(async r=>r.ok?await r.json():null).then(d=>{
  const clock=Date.now(),latest=d?.kind==="public_underdog_native_coverage_v1"?list(d.runs)[0]:null;
  if(!latest){nativeStatus.textContent="No verified Underdog public-source read has been published.";return;}
  const fresh=time(latest.observedAt)<=clock&&clock-time(latest.observedAt)<=30*60000;
  const date=new Date(time(latest.observedAt)).toLocaleString("en-US",{timeZone:"America/Los_Angeles"});
  nativeStatus.textContent=(fresh?"Underdog public-source snapshot":"Last verified Underdog snapshot (older than 30 minutes)")+
   " · "+date+" Pacific · "+list(latest.groups).map(g=>g.sport+" "+g.lines+" lines, "+g.rosterMatches+" research identity matches").join(" · ")+
   (latest.scheduledArchive?" · Scheduled archive verified.":" · Not a verified scheduled archive.")+" Account availability not checked.";
 }).catch(()=>{nativeStatus.textContent="Underdog public-source verification could not be loaded.";});
}
function selected(){
 const r=result?.rows[Number(picker.value)],p=r?.profile;
 if(!r){detail.textContent="";render(output,[]);return;}
 if(!p){detail.textContent=r.status.startsWith("identity_")?r.status.replaceAll("_"," ")+". No history was attached.":"This offer failed the scope, evidence clock, or availability check.";render(output,[]);return;}
 detail.textContent=[r.sourceClass.replaceAll("_"," "),r.source,...(r.identityEvidence?["Research-only roster match ("+r.identityEvidence.method.replaceAll("_"," ")+") · "+r.identityEvidence.source]:[]),"Defense: "+(p.defense?
  p.defense.role.replaceAll("_"," ")+" · "+p.defense.sample+" scope-matched samples, "+fmt(p.defense.allowedPerSample)+" allowed per sample"+(p.defense.opportunityUnit?
   " and "+fmt(p.defense.allowedPerOpportunity)+" per "+p.defense.opportunityUnit:""):"unavailable"),
  "Workload: "+(p.workload?p.workload.sample+" records, "+fmt(p.workload.mean)+" "+p.workload.unit+" ("+p.workload.metric+")":"unavailable"),
  "Current streak: "+(p.streak?p.streak.n+" "+p.streak.outcome:"unavailable"),
  "Venue unknown: "+p.venueUnknown,
  ...(p.missing.length?p.missing.map(x=>x.replaceAll("_"," ")):[])].join(" · ");
 const summarize=(label,x)=>[label,x.higher,x.tie,x.lower,x.played,x.dnp,x.missing,
  fmt(x.mean),x.mean==null?"—":fmt(x.mean-r.line)];
 const w=p.workloadSplits;
 render(output,[...(p.completedSeasons?[summarize("3 completed seasons",p.completedSeasons)]:[]),
  ...(p.activeSeason?[summarize("Active season",p.activeSeason)]:[]),
  ...p.recent.map(x=>summarize("Last "+x.n,x)),summarize("Same opponent",p.headToHead),
  ...Object.entries(p.venueSplits).filter(([,x])=>x.observed).map(([v,x])=>summarize(v[0].toUpperCase()+v.slice(1),x)),
  ...(w?[summarize("Recorded workload < "+fmt(w.at)+" "+w.unit,w.below),
    summarize("Recorded workload ≥ "+fmt(w.at)+" "+w.unit,w.atOrAbove)]:[]),
  ...p.bySeason.map(x=>summarize(x.season,x))]);
}
picker.addEventListener("change",selected);
const esportsStatus=q("[data-esports-history-status]");
if(esportsStatus){
 root.fetch("./data/esports-card-history-status.json",{cache:"no-cache"}).then(async r=>r.ok?await r.json():null).then(d=>{
  if(d?.kind!=="esports_card_history_status_v1"){
   esportsStatus.textContent="Esports history status unavailable.";return;
  }
  const rows=list(d.results).filter(r=>ESP.has(r.sport));
  esportsStatus.textContent=rows.map(r=>r.sport+" "+(r.status==="published"?r.publicRows+" automatic history rows":
   r.status==="restricted_research_only"?"restricted research only":"no reviewed feed for cards")).join(" · ");
 }).catch(()=>{esportsStatus.textContent="Esports history status unavailable.";});
}
q("[data-current-esports-history]")?.addEventListener("change",()=>{if(file.files.length)file.dispatchEvent(new Event("change"));});
file.addEventListener("change",async()=>{
 const ticket=++revision;result=null;picker.replaceChildren();picker.disabled=true;selected();render(compare,[]);
 try{
  const f=file.files[0];if(!f||f.size>32e6)throw Error("Choose a research JSON file under 32 MB.");
  const parsed=JSON.parse(await f.text());
  if(ticket!==revision)return;
  const asOf=new Date().toISOString();
  let identityContextUnavailable=false;
  if(parsed.kind==="current_prop_research_inputs_v1"&&list(parsed.offers).some(o=>wantsIdentity(o)&&!ESP.has(o?.sport))){
   try{
    const r=await root.fetch("./data/current-prop-identity-events.json",{cache:"no-cache"});
    const d=r.ok&&await r.json();
    if(d?.kind!=="current_prop_identity_events_v1"||!Array.isArray(d.events))throw Error();
    if(parsed.identityEvents==null||Array.isArray(parsed.identityEvents))parsed.identityEvents=[...list(parsed.identityEvents),...d.events];
   }catch{identityContextUnavailable=true;}
  }
  if(ticket!==revision)return;
  const includeNFL=q("[data-current-nfl]").checked&&parsed.kind==="current_prop_research_inputs_v1";
  const nativeOffers=includeNFL?prepareIdentities(parsed,asOf).map(r=>r.offer).filter(usesNativeNFL):[];
  const markets=[...new Set(nativeOffers.map(o=>o.market))], missingNFL=[];
  const native=root.CurrentPropNativeHistory, missingHistory=[];
  if(native&&parsed.kind==="current_prop_research_inputs_v1"){
   const offers=prepareIdentities(parsed,asOf).map(r=>r.offer).filter(Boolean);
   const sports=[...new Set(offers.map(o=>o.sport))].filter(s=>s==="NBA"||s==="NHL"||native.esports.has(s));
   const esFile=q("[data-current-esports-history]")?.files?.[0];
   const pack=esFile?(async()=>{
    if(esFile.size>32e6)throw Error("Esports history file exceeds 32 MB.");
    const d=JSON.parse(await esFile.text());
    if(d?.kind!=="current_prop_esports_history_bundle_v1"||!Array.isArray(d.packets)||d.packets.length>5||
      new Set(d.packets.map(p=>p?.sport)).size!==d.packets.length||!d.packets.every(p=>native.esports.has(p?.sport)))
     throw Error("Invalid esports history bundle.");
    return d.packets;
   })():Promise.resolve([]);
   // Attach public official archives plus optional authorized local packets.
   // The uploaded offer and esports files never leave this browser.
   await Promise.all(sports.map(async sport=>{
    try{
     let d;
     if(native.esports.has(sport)){
      d=(await pack.catch(()=>[])).find(p=>p.sport===sport);
      if(!d){
       const r=await root.fetch("./data/current-prop-native-"+sport.toLowerCase()+".json",{cache:"no-cache"});
       if(!r.ok){missingHistory.push(sport+" exact map/mode history");return;}
       d=await r.json();
      }
     }else{
      const r=await root.fetch("./data/current-prop-native-"+sport.toLowerCase()+".json",{cache:"no-cache"});
      if(!r.ok)throw Error();
      d=await r.json();
     }
     const attached=native.terms(d,sport,offers);
     if(attached.length)parsed.history=[...list(parsed.history),...attached];
     else missingHistory.push(sport+" exact native history");
    }catch{missingHistory.push(sport+" history");}
   }));
   // A malformed unused bundle must neither cause an unhandled rejection nor
   // affect the exact-scope results from other data files.
   await pack.catch(()=>{});
  }
  if(ticket!==revision)return;
  await Promise.all(markets.map(async market=>{
   try{
    const response=await root.fetch("./data/current-prop-nfl-"+market+".json",{cache:"no-cache"});
    if(!response.ok)throw Error();
    const nfl=await response.json();
    if(nfl.market!==market)throw Error();
    const native=nflTerms(nfl,nativeOffers.filter(o=>o.market===market));
    parsed.history=[...list(parsed.history),...native.history];
    parsed.defense=[...list(parsed.defense),...native.defense];
    parsed.seasons={...parsed.seasons,NFL:native.seasons};
   }catch{missingNFL.push(market);}
  }));
  if(ticket!==revision)return;
  result=build(parsed,asOf); if(ticket!==revision)return;
  result.rows.forEach((r,i)=>{
   const o=doc.createElement("option");o.value=String(i);
   o.textContent=[r.platform,r.player,r.market,r.period,r.tier,r.side,r.line].filter(x=>x!=null).join(" · ")||"Unverified offer";
   picker.append(o);
  });
  picker.disabled=!result.rows.length;
  state.textContent=result.rows.length+" supplied offers · "+result.rows.filter(r=>r.status==="historical_context_only").length+
   " with exact history · "+result.rows.filter(r=>r.identityEvidence).length+" research-only roster matches · "+result.crossApp.length+" comparable app pairs. Local inputs are not independently authenticated by this page. "+(markets.length?"Published NFL history is opportunity-conditioned. Opponent fallback pools the market cohort, not the player position. ":"")+(missingNFL.length?"Native data unavailable for "+missingNFL.sort().join(", ")+". ":"")+(missingHistory.length?"Native or local history unavailable for "+missingHistory.sort().join(", ")+". ":"")+(identityContextUnavailable?"Published roster evidence could not be loaded.":"");
  render(compare,result.crossApp.map(r=>[r.player,r.market,r.period,r.side,r.prizePicks,r.underdog]));
  selected();
 }catch(e){if(ticket===revision)state.textContent=e instanceof SyntaxError?"The file is not valid JSON.":e.message;}
});
})(typeof window==="object"?window:null);
