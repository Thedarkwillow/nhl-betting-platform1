"use strict";
// Pre-capture readiness (05:25 and 08:25 Pacific). Counts only; no names. For NBA, NHL and NFL:
//  1. schedule coverage: games on the independent ESPN scoreboard starting within the identity horizon that have no
//     identity event (same canonical team pair, start within 15 minutes) in the packet the capture will read;
//  2. board replay: the latest archived Underdog native board's still-upcoming rows matched against that packet
//     (catches team-code and roster-field failures before the next capture);
//  3. unresolved team codes on that board.
// If a sport is not ready, one bounded identity refresh runs (05h: repair slot, 08h: manual slot; immutable, never
// backdated), then everything is re-checked. Still not ready -> exit 1 so the failure supervisor reports it.
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {canonicalTeam}=require("../src/team-identity-registry.cjs");
const M=require("../assets/current-prop-research.js");
// Checked window: events the next captures need (NBA/NHL within 40 h of the check, NFL within 7 days), inside the
// identity horizon (48 h / 168 h) so games at the horizon edge are not counted as missing.
const dt=Date.parse,SPORTS=["NBA","NHL","NFL"],HORIZON_H={NBA:40,NHL:40,NFL:160},LEAGUE={NBA:"basketball/nba",NHL:"hockey/nhl",NFL:"football/nfl"};
const THRESH={missingScheduled:0,boardMatchRate:{NBA:0.8,NHL:0.8,NFL:0.85}};
const et=t=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/New_York"}).format(new Date(t)).replace(/-/g,"");
const pt=t=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Los_Angeles"}).format(new Date(t));
async function scoreboard(sport,now,client){
 const days=sport==="NFL"?8:3,out=[];let requests=0,verifiedDays=0;
 for(let k=0;k<days;k++){requests++;let j=null;
  try{const r=await client("https://site.api.espn.com/apis/site/v2/sports/"+LEAGUE[sport]+"/scoreboard?dates="+et(dt(now)+k*86400000),{headers:{Accept:"application/json"},signal:AbortSignal.timeout(20000)});if(r.status===200)j=JSON.parse(await r.text());}catch{}
  if(!Array.isArray(j?.events))continue;
  verifiedDays++;
  for(const e of j.events??[]){const c=e.competitions?.[0];if(c?.status?.type?.state!=="pre")continue;const s=dt(e.date);if(!(s>dt(now)+90*60000&&s<=dt(now)+HORIZON_H[sport]*3600000))continue;
   const teams=(c.competitors??[]).map(x=>canonicalTeam(sport,x.team?.abbreviation)).filter(Boolean);if(teams.length===2)out.push({startAt:e.date,teams});}}
 return {games:out,requests,verifiedDays,expectedDays:days};
}
// Pure: schedule games without an identity event for the same pair within 15 minutes.
function scheduleCoverage(games,events,at=new Date().toISOString()){
 const ev=events.map(e=>({t:dt(e.startAt),k:e.teams.map(x=>canonicalTeam(e.sport,x.code)).sort().join("|")}));
 const missingReasons={},missing=games.filter(g=>{
  const k=[...g.teams].sort().join("|"),t=dt(g.startAt),paired=ev.filter(e=>e.k===k);
  if(paired.some(e=>Math.abs(e.t-t)<=15*60000))return false;
  const reason=!paired.length?"no_canonical_team_pair":!Number.isFinite(t)||!paired.some(e=>Number.isFinite(e.t))?"same_pair_clock_unverified":"same_pair_clock_mismatch";
  missingReasons[reason]=(missingReasons[reason]??0)+1;return true;
 });
 return {scheduled:games.length,withIdentity:games.length-missing.length,missing:missing.length,missingHoursAhead:missing.map(g=>Math.round((dt(g.startAt)-dt(at))/3600000)),missingReasons};
}
async function latestBoard(a,sport,now){
 for(let k=0;k<=2;k++){const d=pt(dt(now)-k*86400000);for(const slot of ["09","06"]){
  const rec=await a.read(["morning",d,slot,"underdog-native","scheduled",sport+"-receipt.json"].join("/"),{missingOk:true});if(!rec)continue;
  const r=JSON.parse(rec.toString()),raw=await a.read(["morning",d,slot,"underdog-native","scheduled",sport+"-"+r.archiveDigest+".json"].join("/"),{missingOk:true});
  if(raw)return {date:d,slot,doc:JSON.parse(raw.toString())};}}
 return null;
}
// Pure: replay upcoming board rows against the packet with the shared matcher.
function boardReplay(sport,doc,events,now){
 const rows=(doc?.rows??[]).map(r=>r.identity).filter(o=>o&&dt(o.startAt)>dt(now)+15*60000&&dt(o.startAt)<=dt(now)+HORIZON_H[sport]*3600000).map(o=>({...o,observedAt:now}));
 const res=rows.length?M.prepareIdentities({identityEvents:events.filter(e=>e.sport===sport),offers:rows},now):[];
 const by={};for(const x of res){const s=x.offer?.playerId?"matched":x.status??"unmatched";by[s]=(by[s]??0)+1;}
 // A code resolves when the capture's own matcher maps it to a team of an identity event for this sport.
 const keys=new Set(events.filter(e=>e.sport===sport).flatMap(e=>e.teams.map(t=>M.teamIdentityKey(sport,t.code))));
 const codes=new Set();for(const o of rows)for(const c of [o.team,o.opponent])if(c&&!keys.has(M.teamIdentityKey(sport,c))&&!canonicalTeam(sport,c))codes.add(String(c));
 // Team codes are public league abbreviations (no player data), listed so a missing alias can be added.
 return {upcomingRows:rows.length,matched:by.matched??0,matchRate:rows.length?(by.matched??0)/rows.length:null,byStatus:by,unresolvedTeamCodes:codes.size,unresolvedCodes:[...codes].sort().slice(0,10)};
}
function verdict(sport,s,b){
 const reasons=[];if(["scoreboard_unavailable","scoreboard_partial"].includes(s?.status))reasons.push(s.status);
 if(s&&s.missing>THRESH.missingScheduled)reasons.push("scheduled_games_without_identity");
 if(b&&b.upcomingRows>=20&&b.matchRate<THRESH.boardMatchRate[sport])reasons.push("board_replay_match_rate_low");
 if(b&&b.unresolvedTeamCodes)reasons.push("unresolved_team_codes");return reasons;
}
async function check(a,now,client){
 const ident=await require("./current-independent-identity.cjs").asOfIdentity(a,now),out={};let requests=0;
 for(const sport of SPORTS){const sb=await scoreboard(sport,now,client);requests+=sb.requests;
  const events=ident.events.filter(e=>e.sport===sport),s={...scheduleCoverage(sb.games,events,now),sourceDaysVerified:sb.verifiedDays,sourceDaysExpected:sb.expectedDays};
  if(sb.verifiedDays<sb.expectedDays)s.status=sb.verifiedDays?"scoreboard_partial":"scoreboard_unavailable";
  const board=await latestBoard(a,sport,now),b=board?{board:board.date+"/"+board.slot,...boardReplay(sport,board.doc,ident.events,now)}:null;
  out[sport]={identityEvents:events.length,schedule:s,boardReplay:b??{status:"no_recent_board"},notReady:verdict(sport,s,b)};}
 return {bySport:out,requests};
}
async function run(a,{now=()=>new Date().toISOString(),client=fetch,checkOnly=false}={}){
 const at=now(),hour=Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",hour12:false}).format(new Date(at)));
 const first=await check(a,at,client),receipt={kind:"public_capture_readiness_v1",at,first:first.bySport,repair:null,final:first.bySport,requests:first.requests,paidRequests:0,namesPrinted:0};
 // Scoreboard failure alone cannot be repaired by requesting identity data.
 const notReady=Object.entries(first.bySport).filter(([,v])=>v.notReady.some(r=>!["scoreboard_unavailable","scoreboard_partial"].includes(r))).map(([k])=>k);
 if(notReady.length&&!checkOnly){const slot=hour===5?"repair":"manual";
  try{const r=await require("./current-independent-identity.cjs").refresh(a,{slot,clock:()=>new Date().toISOString()});receipt.repair={slot,status:r.status,requests:r.requests,failures:r.failures??{},sports:notReady,discoveryScope:r.requests===0?"no_new_requests":"all_sports",
   discoveryStageCounts:Object.fromEntries(["nhl_schedule_matches","nhl_archived_schedule_matches","nba_espn_schedule_matches","nba_official_schedule_unmatched","nfl_espn_schedule_matches","nfl_schedule_unmatched"].filter(k=>Number.isSafeInteger(r.byStage?.[k])&&r.byStage[k]>=0).map(k=>[k,r.byStage[k]])),
   readbackEvents:Array.isArray(r.events)?Object.fromEntries(SPORTS.map(s=>[s,r.events.filter(e=>e.sport===s).length])):null};receipt.requests+=r.requests??0;}
  catch(e){receipt.repair={slot,status:"refresh_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"};}
  const again=await check(a,new Date().toISOString(),client);receipt.final=again.bySport;receipt.requests+=again.requests;}
 receipt.ready=Object.values(receipt.final).every(v=>!v.notReady.length);
 receipt.status=receipt.ready?(receipt.repair?"ready_after_repair":"ready"):checkOnly?"not_ready_check_only":"not_ready";
 receipt.checkOnly=checkOnly;
 return receipt;
}
if(require.main===module)run(archiveFrom(process.env),{checkOnly:process.argv[2]==="--check-only"}).then(r=>{console.log(JSON.stringify(r));require("node:fs").writeFileSync("data/capture-readiness.json",JSON.stringify(r)+"\n");if(!r.ready)process.exitCode=1;})
 .catch(e=>{console.error(JSON.stringify({status:"capture_readiness_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={scheduleCoverage,boardReplay,verdict,run,THRESH,HORIZON_H};
