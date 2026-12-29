"use strict";
// Secondary lineup facts only. No PropLine odds/projections. Documented contract:
// https://prop-line.com/docs#starting-lineups ; https://prop-line.com/terms
const sportKeys={NBA:"basketball_nba",NFL:"football_nfl",NHL:"hockey_nhl"};
const dt=Date.parse,hash=x=>/^[a-f0-9]{64}$/.test(x??"");
// The early collection exception is restricted to NBA official event-specific
// injuries. Lineups, other injury reports and sportsbook calls stay near-game.
const eligibleWindow=(e,sport,at,kind="lineups")=>e.sport===sport&&dt(at)<dt(e.startAt)-900000&&dt(e.startAt)<=dt(at)+(kind==="injuries"&&sport==="NBA"?24:6)*3600000;
const exactOfficialInjury=(p,e,at)=>e.sport==="NBA"&&dt(p.official_game_at)===dt(e.startAt)&&dt(p.official_report_at)<=dt(at)&&dt(at)-dt(p.official_report_at)<=12*3600000&&dt(p.official_report_at)>=dt(p.source_updated_at);

const eastern=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});
// Use the existing reviewed exact league registry for NHL code aliases.
// The older four-entry table omitted six known source abbreviations. No
// city/nickname/fuzzy lookup or inferred missing label is permitted here.
const NHL_TEAMS=require("../config/team-identity-registry.json").sports.NHL;
const nhlAlias=t=>typeof t==="string"&&Object.hasOwn(NHL_TEAMS.aliases,t);
const expandedNhlAlias=t=>nhlAlias(t)&&!["TB","LA","NJ","SJ"].includes(t);
const team=(s,t)=>s==="NHL"?(nhlAlias(t)?NHL_TEAMS.aliases[t]:t):(s==="NFL"?{LA:"LAR",JAC:"JAX",WSH:"WAS",AZ:"ARI"}:s==="NBA"?{NY:"NYK",GS:"GSW",NO:"NOP",SA:"SAS",UTAH:"UTA",WSH:"WAS",PHO:"PHX",BRK:"BKN"}:{})[t]??t;
const canonName=x=>typeof x==="string"?x.normalize("NFC").trim().replace(/\s+/g," ").toLowerCase():null;
// JSON source IDs must be exact scalar values. String coercion admits arrays
// and can round unsafe numbers before the independent game identity join.
const numericId=x=>typeof x==="string"&&/^\d+$/.test(x)&&/[1-9]/.test(x)||typeof x==="number"&&Number.isSafeInteger(x)&&x>0;
const ids=(s,x)=>!numericId(x)?null:s==="NBA"&&/^00[26]\d{7}$/.test(String(x))?String(x).replace(/^0+/,""):String(x);
function exactEvent(g,sport,events,nfl,at,count=()=>{}){
 if(!g||!numericId(g.source_game_id)||!/^\d{4}-\d{2}-\d{2}$/.test(g.game_date??"")||!Array.isArray(g.teams)||g.teams.length!==2||g.teams.filter(t=>t.home===true).length!==1||g.teams.filter(t=>t.home===false).length!==1){count("game_contract_unverified");return null;}
 const pair=side=>team(sport,g.teams.find(t=>t.home===side).team_abbr);
 const validPair=values=>values.every(x=>typeof x==="string"&&x.length>0)&&new Set(values).size===2;
 const sourceCodes=[pair(true),pair(false)];
 if(!validPair(sourceCodes)){count("game_team_pair_unverified");return null;}
 const eventPair=e=>{
  if(!Array.isArray(e.teams)||e.teams.length!==2||e.teams.filter(t=>t?.homeAway==="home").length!==1||e.teams.filter(t=>t?.homeAway==="away").length!==1)return false;
  const codes=e.teams.map(t=>team(sport,t.code));
  if(!validPair(codes))return false;
  // A registry-alias expansion is only valid for two actual distinct
  // independently retained league teams.
  if(sport==="NHL"&&(g.teams.some(t=>nhlAlias(t.team_abbr))||e.teams.some(t=>nhlAlias(t.code)))&&
      [...sourceCodes,...codes].some(t=>!NHL_TEAMS.canonical.includes(t)))return false;
  return ["home","away"].every(side=>team(sport,e.teams.find(t=>t.homeAway===side).code)===pair(side==="home"));
 };
 const sameSport=events.filter(e=>e.sport===sport);
 const verified=sameSport.filter(e=>Array.isArray(e.roster)&&e.teams?.length===2&&e.identityProofs?.length>=2&&e.identityProofs.every(hash)&&new Set(e.identityProofs).size>=2&&dt(e.observedAt)<=dt(at)&&dt(at)<dt(e.startAt)-900000);
 const sameId=sport==="NFL"?[]:verified.filter(e=>ids(sport,e.eventId)===ids(sport,g.source_game_id));
 const missingNhlId=()=>{
  if(sport!=="NHL"||sameId.length)return;
  count("nhl_source_game_id_current_scope_missing");
  const capturedDay=eastern.format(new Date(at));
  count(g.game_date<capturedDay?"nhl_source_game_date_before_capture_day":g.game_date>capturedDay?"nhl_source_game_date_after_capture_day":"nhl_source_game_date_on_capture_day");
  count(sameSport.some(e=>ids(sport,e.eventId)===ids(sport,g.source_game_id))?"nhl_source_game_id_retained_outside_verified_scope":"nhl_source_game_id_absent_retained_scope");
 };
 const matches=verified.filter(e=>eastern.format(new Date(e.startAt))===g.game_date&&eventPair(e));
 if(!matches.length){
  count("no_current_exact_team_date_identity");
  // Counts-only first-failure reasons, without exposing any IDs or clocks.
  const samePair=verified.filter(e=>eventPair(e));
  missingNhlId();
  if(!sameSport.length)count("no_current_sport_identity");
  else if(!verified.length)count("current_identity_proof_or_clock_unverified");
  else if(sameId.length===1&&!samePair.includes(sameId[0]))count("source_game_id_team_pair_conflict");
  else if(!samePair.length)count("current_team_pair_unmatched");
  else count(sameId.length===1?"source_game_id_game_date_conflict":"current_team_date_unmatched");
  return null;
 }
 const possible=matches.flatMap(e=>{
  if(sport!=="NFL")return ids(sport,e.eventId)===ids(sport,g.source_game_id)?[{event:e,nflGame:null,nfl:null}]:[];
  const found=nfl.flatMap(x=>hash(x.digest)&&dt(x.doc?.observedAt)<=dt(at)?(x.doc.games??[]).filter(z=>numericId(z.espnEventId)&&String(z.espnEventId)===String(g.source_game_id)&&typeof z.gameId==="string"&&typeof e.eventId==="string"&&z.gameId===e.eventId&&dt(z.startAt)===dt(e.startAt)&&z.completedScoreObserved===false&&team(sport,z.home)===pair(true)&&team(sport,z.away)===pair(false)).map(z=>({event:e,nflGame:z,nfl:x})):[]);
  return found.length===1?found:[];
 });
 if(possible.length!==1){if(!possible.length)missingNhlId();count(possible.length?"event_crosswalk_ambiguous":"event_source_id_crosswalk_missing");return null;}return possible[0];
}
function exactPlayer(sport,p,t,match,count=()=>{}){
 const {event:e,nflGame:game,nfl}=match,source=typeof p.player_id==="string"?p.player_id:"";
 const reject=reason=>{count("player_identity_"+reason);return null;};
 const base=sport==="NBA"?/^nba:(\d+)$/:sport==="NHL"?/^nhl:(\d+)$/:/^espn(?:\.nfl)?:(\d+)$/;
 const m=source.match(base);if(!m)return reject("source_id_invalid");
 const name=canonName(p.player_name);if(!name)return reject("source_name_invalid");
 let pid=m[1];
 if(sport==="NFL"){
  // These staged checks are the original exact weekly ESPN/GSIS predicate,
  // with one counts-only first-failure reason. No suffix or fuzzy admission.
  const found=(nfl.doc.rosters??[]).filter(r=>numericId(r.espnId)&&String(r.espnId)===pid);
  if(!found.length)return reject("nfl_espn_id_missing");
  const week=found.filter(r=>Number(r.week)===Number(game.week));
  if(!week.length)return reject("nfl_week_mismatch");
  const teams=week.filter(r=>team(sport,r.team)===t);
  if(!teams.length)return reject("nfl_team_mismatch");
  const valid=teams.filter(r=>/^00-\d{7}$/.test(r.gsisId??""));
  if(!valid.length)return reject("nfl_gsis_invalid");
  const rows=valid.filter(r=>canonName(r.name)===name);
  if(!rows.length)return reject("nfl_name_mismatch");
  const ids=new Set(rows.map(r=>r.gsisId));if(ids.size!==1)return reject("nfl_gsis_ambiguous");pid=[...ids][0];
 }
 const byId=e.roster.filter(x=>(sport==="NFL"?typeof x.playerId==="string":numericId(x.playerId))&&String(x.playerId)===pid);
 if(!byId.length)return reject("roster_id_missing");
 if(byId.length!==1)return reject("roster_id_ambiguous");
 const player=byId[0];
 if(team(sport,player.team)!==t)return reject("roster_team_mismatch");
 if(canonName(player.name)!==name)return reject("roster_name_mismatch");
 return player;
}
function normalize(doc,sport,events,nfl,at){
 if(doc?.sport!==sportKeys[sport]||!Array.isArray(doc.games)||doc.games.length>100)throw Error("propline_schema");
 const rows=[],seen=new Set(),diagnostics={};let matched=0;
 const count=k=>{diagnostics[k]=(diagnostics[k]??0)+1;};
 // Reject duplicated source games rather than choosing arbitrary revisions.
 for(const g of doc.games){
  const match=exactEvent(g,sport,events,nfl,at,count);if(!match)continue;
  const e=match.event,id=String(e.eventId);
  if(doc.games.filter(x=>String(x?.source_game_id)===String(g.source_game_id)).length!==1||seen.has(id)){count("duplicate_event");continue;}seen.add(id);matched++;count("matched_event");
  if(sport==="NHL"&&(g.teams.some(t=>expandedNhlAlias(t.team_abbr))||e.teams.some(t=>expandedNhlAlias(t.code))))count("nhl_registry_expanded_alias_event_matched");
  for(const t of g.teams){
   const tm=team(sport,t.team_abbr);
   if(!["expected","confirmed"].includes(t.status)||!Array.isArray(t.players)||t.players.length>150||!(dt(t.updated_at)<=dt(at))){count("team_status_or_clock_unverified");continue;}
   const entries=t.players.flatMap(p=>{
    if(!["expected","confirmed"].includes(p.status)||typeof p.role!=="string"||!(dt(p.since)<=dt(at)&&dt(p.since)<=dt(t.updated_at))){count("player_role_or_clock_unverified");return [];}
    const player=exactPlayer(sport,p,tm,match,count);if(!player){count("exact_player_identity_unmatched");return [];}
    if(t.players.filter(x=>x.player_id===p.player_id).length!==1){count("duplicate_player");return [];}
    return [{p,player}];
   });
   const five=entries.filter(x=>x.p.role==="starter"&&x.p.status==="confirmed");
   const completeFive=sport==="NBA"&&t.status==="confirmed"&&five.length===5&&t.players.filter(x=>x.role==="starter").length===5&&new Set(five.map(x=>x.player.playerId)).size===5;
   const goalie=entries.filter(x=>["starting_goalie","starter"].includes(x.p.role)&&x.p.status==="confirmed"&&String(x.player.position).toUpperCase()==="G");
   // A competing explicit source goalie claim must not disappear merely
   // because its roster identity or clock failed downstream normalization.
   const sourceGoalies=sport==="NHL"&&t.status==="confirmed"?t.players.filter(p=>p.status==="confirmed"&&(p.role==="starting_goalie"||p.role==="starter"&&(String(p.position??"").toUpperCase()==="G"||goalie.some(x=>x.p===p)))):[];
   const uniqueGoalie=goalie.length===1&&sourceGoalies.length===1&&sourceGoalies[0]===goalie[0].p;
   if(sourceGoalies.length&&!uniqueGoalie)count("nhl_goalie_source_claim_ambiguous_or_unverified");
   for(const {p,player} of entries){
    const confirmed=t.status==="confirmed"&&p.status==="confirmed",pos=String(player.position??"").toUpperCase();
    let kind=null,role=null;
    // Provider documents explicit confirmed NBA/NFL starters and bench,
    // and NHL dressed active roster and starter goalie. This verifies a
    // pregame roster report, not minutes played or injury clearance.
    const rosterAvailable=confirmed&&(sport==="NHL"?["active","starting_goalie","starter"].includes(p.role):["starter","bench","active"].includes(p.role));
    if(confirmed&&["inactive","scratch","scratched","out"].includes(p.role))kind="out";
    if(confirmed&&sport==="NBA"&&completeFive&&p.role==="starter"){kind="nba_published_starter";role="starter";}
    if(confirmed&&sport==="NBA"&&completeFive&&p.role==="bench"){kind="nba_not_listed_starter";role="nonstarter";}
    if(confirmed&&sport==="NFL"&&p.role==="starter"&&pos&&((pos==="QB")===(String(p.position??"").toUpperCase()==="QB"))){kind=pos==="QB"?"announced_qb":"announced_starter";}
    if(confirmed&&sport==="NHL"&&uniqueGoalie&&goalie[0].player===player){kind="confirmed_goalie";}
    if(!kind&&rosterAvailable)kind="available";
    rows.push({sport,eventId:id,startAt:e.startAt,team:tm,playerId:String(player.playerId),position:player.position??null,providerRole:p.role,providerStatus:confirmed?"confirmed":"expected",kind,role,positivePregameRosterVerified:rosterAvailable,positiveParticipationVerified:false,reportedAt:p.since,observedAt:at,sourceGameId:String(g.source_game_id),identityDigests:e.identityProofs,...(match.nfl?{nflIdentityDigest:match.nfl.digest}:{})});
   }
  }
 }
 diagnostics.retained_rows=rows.length;
 return {rows,matched,sourceGames:doc.games.length,diagnostics:{counts:diagnostics}};
}
// PropLine injury report is a current team-level adverse-status source,
// NOT a complete event roster or medical clearance. Bind only exact IDs
// to a unique current event and roster. NBA official game claims must
// explicitly match the target game, and override older ESPN evidence.
function normalizeInjuries(doc,sport,events,nfl,at){
 if(doc?.sport!==sportKeys[sport]||!Array.isArray(doc.players)||doc.players.length>5000||doc.count!==doc.players.length)throw Error("propline_injury_schema");
 const rows=[],seen=new Set(),diagnostics={};
 const count=k=>{diagnostics[k]=(diagnostics[k]??0)+1;};
 const codes={out:"out",doubtful:"doubtful",questionable:"questionable",game_time_decision:"questionable",day_to_day:"questionable",out_first_half:"questionable",injured_list:"questionable",suspended:"questionable"};
 for(const p of doc.players){
  const tm=team(sport,p.team_abbr);
  if(typeof p.player_id!=="string"||!tm||doc.players.filter(x=>x.player_id===p.player_id&&team(sport,x.team_abbr)===tm).length!==1){count("duplicate_or_invalid_player");continue;}
  const candidates=events.filter(e=>e.sport===sport&&e.teams?.length===2&&e.teams.some(t=>team(sport,t.code)===tm)&&Array.isArray(e.roster)&&e.identityProofs?.length>=2&&e.identityProofs.every(hash)&&new Set(e.identityProofs).size>=2&&dt(e.observedAt)<=dt(at)&&eligibleWindow(e,sport,at,"injuries"));
  // An explicit, timely official game report identifies its own event.
  // Do not combine that exact match with a different near-game generic team
  // candidate, or fall back through an ambiguous exact clock or roster.
  const officialMatches=candidates.filter(e=>exactOfficialInjury(p,e,at));
  const eligible=officialMatches.length?officialMatches:candidates.filter(e=>eligibleWindow(e,sport,at));
  if(eligible.length!==1){count(eligible.length?"current_event_ambiguous":"current_event_missing");if(!eligible.length&&sport==="NBA"&&candidates.length)count("early_nba_official_game_or_report_clock_unverified");continue;}
  const e=eligible[0],id=String(e.eventId);
  let match={event:e,nflGame:null,nfl:null};
  if(sport==="NFL"){
   const found=nfl.flatMap(x=>hash(x.digest)&&dt(x.doc?.observedAt)<=dt(at)?(x.doc.games??[]).filter(g=>String(g.gameId)===id&&dt(g.startAt)===dt(e.startAt)&&g.completedScoreObserved===false&&e.teams.every(t=>team(sport,t.code)===team(sport,t.homeAway==="home"?g.home:g.away))).map(g=>({event:e,nflGame:g,nfl:x})):[]);
   if(found.length!==1){count(found.length?"nfl_crosswalk_ambiguous":"nfl_crosswalk_missing");continue;}match=found[0];
  }
  const player=exactPlayer(sport,p,tm,match,count);if(!player){count("exact_player_identity_unmatched");continue;}
  let kind=codes[p.status_code],reportedAt=p.source_updated_at,scope="current_team_injury_report";
  const official=exactOfficialInjury(p,e,at);
  if(official){
   kind=codes[String(p.official_status).toLowerCase()];reportedAt=p.official_report_at;scope="nba_official_game_injury_report";
  }else if(sport==="NBA"&&p.official_status&&["available","probable"].includes(String(p.official_status).toLowerCase())&&dt(p.official_report_at)>=dt(reportedAt)){count("official_available_not_adverse");continue;}
  // A stale or not-yet-published report does not support an actionable role.
  if(!kind||!(dt(reportedAt)<=dt(at)&&dt(at)-dt(reportedAt)<=72*3600000)){count("adverse_status_or_clock_unverified");continue;}
  const k=JSON.stringify([id,tm,player.playerId]);if(seen.has(k)){count("duplicate_player_event");continue;}seen.add(k);
  rows.push({sport,eventId:id,startAt:e.startAt,team:tm,playerId:String(player.playerId),position:player.position??null,
   kind,providerStatus:"reported",providerRole:null,reportScope:scope,providerRawStatus:p.status_code,positivePregameRosterVerified:false,positiveParticipationVerified:false,reportedAt,observedAt:at,identityDigests:e.identityProofs,...(match.nfl?{nflIdentityDigest:match.nfl.digest}:{})});
  if(official){count("retained_official_game_rows");if(!eligibleWindow(e,sport,at))count("retained_early_official_game_rows");}else count("retained_generic_team_rows");
 }
 diagnostics.retained_rows=rows.length;
 return {rows,matched:new Set(rows.map(x=>x.eventId)).size,sourceGames:0,sourcePlayers:doc.players.length,diagnostics:{counts:diagnostics}};
}
module.exports={normalize,normalizeInjuries,sportKeys,team,exactPlayer,eligibleWindow};



