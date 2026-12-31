"use strict";
// Hosted-only collector: official play-by-play + official shift pages -> reconstructed PP/PK seconds per skater, with
// independent situationCode agreement. Probe mode prints endpoint status and top-level schema keys only. Official-totals
// reconciliation is attempted only against endpoints the probe confirms; otherwise it is reported as not_reconciled.
const fs=require("node:fs"),path=require("node:path");
const {officialPbpUrl,officialShiftsUrl,validateShiftPages,seconds}=require("../src/nhl-official-period-events.cjs");
const {strengthSegments,specialTeamsSeconds,situationAgreement}=require("../src/nhl-special-teams.cjs");
const {sha,archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const BASE="morning/nhl-special-teams/v1";
const START={1:0,2:1200,3:2400,4:3600};
const outDir="research/independent-traditional-history/nhl-regulation";
function gameIds(root,limit){
 const dir=path.join(root,outDir);if(!fs.existsSync(dir))return [];
 const ids=new Set();for(const f of fs.readdirSync(dir)){try{const d=JSON.parse(fs.readFileSync(path.join(dir,f)));if(/^\d{4}02\d{4}$/.test(d.eventId??""))ids.add(d.eventId);}catch{}}
 return [...ids].sort().reverse().slice(0,limit);
}
async function getRaw(client,url){const r=await client(url,{redirect:"error",signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error("http_"+r.status);return Buffer.from(await r.arrayBuffer());}
async function getJson(client,url){return JSON.parse(await getRaw(client,url));}
class Diag extends Error{constructor(code,detail){super(code);this.detail=detail;}}
async function shifts(client,id){const pages=[];let loaded=0,total=null;
 for(let i=0;i<10;i++){const p=await getJson(client,officialShiftsUrl(id,{start:loaded,limit:500}));
  if(!Number.isSafeInteger(p.total)||!Array.isArray(p.data))throw new Diag("shift_schema",{page:i});
  if(total!==null&&p.total!==total)throw new Diag("shift_total_changed",{page:i,first:total,now:p.total});
  total=p.total;loaded+=p.data.length;pages.push(p);if(p.data.length===0||loaded>=total)break;}
 try{return validateShiftPages(pages,id).filter(r=>r.typeCode===517);}
 catch(e){throw new Diag(e.message,{total,loaded,pages:pages.length,pageSizes:pages.map(x=>x.data.length),typeCodes:[...new Set(pages.flatMap(x=>x.data.map(r=>r.typeCode)))].sort(),distinctIds:new Set(pages.flatMap(x=>x.data.map(r=>r.id))).size});}}
function reconstruct(pbp,shiftRows){
 const homeId=pbp.homeTeam?.id,awayId=pbp.awayTeam?.id,plays=pbp.plays??[];
 const r=strengthSegments(plays,{homeId,awayId}),agree=situationAgreement(plays,r.segments,{homeId,awayId});
 const pos=new Map((pbp.rosterSpots??[]).map(r=>[r.playerId,r.positionCode]));
 const by=new Map();
 for(const s of shiftRows){const a=START[s.period],b=seconds(s.startTime),c=seconds(s.endTime);if(a===undefined||b===null||c===null||c<b)continue;
  const k=s.playerId,e=by.get(k)??{playerId:k,side:s.teamId===homeId?1:s.teamId===awayId?-1:0,shifts:[]};e.shifts.push({startElapsed:a+b,endElapsed:a+c});by.set(k,e);}
 const players=[...by.values()].filter(p=>p.side!==0).map(p=>({playerId:p.playerId,pos:pos.get(p.playerId)??null,...specialTeamsSeconds(p.shifts,r.segments,p.side),total:p.shifts.reduce((n,x)=>n+x.endElapsed-x.startElapsed,0)}));
 return {gameEnd:r.gameEnd,issues:r.issues,situation:agree,players,ppSegmentSeconds:r.segments.filter(g=>g.diffHome!==0).reduce((n,g)=>n+g.end-g.start,0)};
}
// Official per-game PP/SH time on ice (seconds) for reconciliation.
const toiUrl=id=>"https://api.nhle.com/stats/rest/en/skater/timeonice?isAggregate=false&isGame=true&start=0&limit=100&cayenneExp="+encodeURIComponent("gameId="+id);
function parseToi(j){if(!Number.isSafeInteger(j.total)||!Array.isArray(j.data)||j.data.length!==j.total)throw Error("toi_incomplete");
 return new Map(j.data.map(r=>[r.playerId,{pp:r.ppTimeOnIce,sh:r.shTimeOnIce}]));}
const officialToi=async(client,id)=>parseToi(await getJson(client,toiUrl(id)));
function reconcileOfficial(allPlayers,official){
 const goalies=allPlayers.filter(p=>p.pos==="G").length,unknownPos=allPlayers.filter(p=>p.pos===null).length;
 const players=allPlayers.filter(p=>p.pos!=="G");
 let matched=0,exact=0,within2=0,absSum=0,missing=0,bad=0;const diffs=[];
 for(const p of players){const o=official.get(p.playerId);if(!o){missing++;continue;}
  if(!Number.isFinite(o.pp)||!Number.isFinite(o.sh)){bad++;continue;}
  matched++;const d=Math.abs(p.pp-o.pp)+Math.abs(p.pk-o.sh);absSum+=d;if(d===0)exact++;if(d<=2)within2++;diffs.push(d);}
 diffs.sort((a,b)=>a-b);
 return {players:players.length,goaliesExcluded:goalies,unknownPosition:unknownPos,matched,missingOfficial:missing,badOfficial:bad,exact,within2s:within2,meanAbsSeconds:matched?Math.round(absSum/matched*100)/100:null,p95AbsSeconds:diffs.length?diffs[Math.floor(diffs.length*.95)]:null};
}

// Only reuse the existing authorized and independently reconciled Event
// Summary/boxscore/landing route for an exact *final* PBP game. It is not a
// retry of a denied endpoint and never substitutes a missing count with zero.
const digestOk=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
function toiExpected(pbp,id){
 const teams=[pbp.awayTeam?.abbrev,pbp.homeTeam?.abbrev].sort(),t=Date.parse(pbp.startTimeUTC);
 if(String(pbp.id)!==String(id)||!["OFF","FINAL"].includes(pbp.gameState)||!Number.isFinite(t)||
  !teams.every(x=>typeof x==="string"&&/^[A-Z]{2,3}$/.test(x))||teams[0]===teams[1]||
  !/^\d{4}-\d{2}-\d{2}$/.test(pbp.gameDate??"")||
  ![pbp.awayTeam,pbp.homeTeam].every(x=>Number.isSafeInteger(x.id)&&Number.isSafeInteger(x.score)&&x.score>=0)||
  pbp.awayTeam.id===pbp.homeTeam.id||!Array.isArray(pbp.rosterSpots))return null;
 return {eventId:String(id),startAt:pbp.startTimeUTC,teams};
}
// Counts-only feasibility audit for credited goalies when Event Summary omits
// strength clocks. A matching event and shift is NOT a workload packet;
// full source retention/replay and independent credit totals remain required.
function goalieShiftCandidates(pbp,box,landing,shifts){
 const out={},add=k=>{out[k]=(out[k]??0)+1;};
 if(!Number.isSafeInteger(pbp?.id)||!/^\d{4}02\d{4}$/.test(String(pbp.id))||!toiExpected(pbp,pbp.id)||[box,landing].some(d=>!d||String(d.id)!==String(pbp.id)||!FINAL.has(d.gameState)||Date.parse(d.startTimeUTC)!==Date.parse(pbp.startTimeUTC)||d.gameDate!==pbp.gameDate||["awayTeam","homeTeam"].some(k=>d[k]?.id!==pbp[k]?.id||d[k]?.abbrev!==pbp[k]?.abbrev||d[k]?.score!==pbp[k]?.score))){add("goalie_game_identity_unverified");return out;}
 const goalies=new Map();
 for(const side of ["away","home"])for(const g of box.playerByGameStats?.[side+"Team"]?.goalies??[]){const a=goalies.get(g.playerId)??[];a.push({g,side});goalies.set(g.playerId,a);}
 for(const period of landing.summary?.scoring??[])for(const goal of period.goals??[]){
  const ids=[goal.playerId,...(goal.assists??[]).map(a=>a.playerId)];
  const kind=period.periodDescriptor?.periodType,n=period.periodDescriptor?.number;
  if(!(kind==="REG"&&[1,2,3].includes(n)||kind==="OT"&&n===4))continue;
  for(const id of ids.filter(x=>goalies.has(x))){
   const choices=goalies.get(id),who=choices[0],tm=pbp[who.side+"Team"],roster=pbp.rosterSpots.filter(x=>x.playerId===id);
   if(choices.length!==1||!Number.isSafeInteger(id)||ids.filter(x=>x===id).length!==1||who.g.position!==undefined&&who.g.position!=="G"||roster.length!==1||roster[0].teamId!==tm.id||roster[0].positionCode!=="G"||goal.teamAbbrev?.default!==tm.abbrev){add("goalie_identity_unverified");continue;}
   const t=seconds(goal.timeInPeriod),matching=pbp.plays.filter(x=>x.typeDescKey==="goal"&&x.periodDescriptor?.number===n&&x.periodDescriptor.periodType===period.periodDescriptor.periodType&&seconds(x.timeInPeriod)===t&&t!==null&&t<=(n===4?300:1200)&&x.details?.eventOwnerTeamId===tm.id&&JSON.stringify([x.details.scoringPlayerId,x.details.assist1PlayerId,x.details.assist2PlayerId].filter(v=>v!==undefined&&v!==null))===JSON.stringify(ids));
   if(matching.length!==1){add("goal_event_unmatched");continue;}
   const code=matching[0].situationCode,sign=who.side==="home"?1:-1;
   if(!/^1[3-6][3-6]1$/.test(code??"")||({pp:1,sh:-1,ev:0}[goal.strength])!==Math.sign((Number(code[2])-Number(code[1]))*sign)){add("goal_strength_unverified");continue;}
   const ss=shifts.filter(x=>x.playerId===id).map(x=>({...x,a:seconds(x.startTime),b:seconds(x.endTime),d:seconds(x.duration)})).sort((a,b)=>a.period-b.period||a.a-b.a);
   if(!ss.length||new Set(ss.map(x=>x.id)).size!==ss.length||ss.some((x,i)=>!Number.isSafeInteger(x.id)||x.id<=0||x.gameId!==pbp.id||x.typeCode!==517||x.teamId!==tm.id||!Number.isInteger(x.period)||x.period<1||x.period>4||x.a===null||x.b===null||x.b<=x.a||x.b>(x.period===4?300:1200)||x.b-x.a!==x.d||i>0&&ss[i-1].period===x.period&&ss[i-1].b>x.a)){add("goalie_shift_invalid");continue;}
   if(seconds(who.g.toi)!==ss.reduce((sum,x)=>sum+x.d,0)){add("goalie_box_total_unmatched");continue;}
   if(!ss.some(x=>x.period===n&&x.a<t&&t<x.b)){add("goalie_shift_at_goal_unverified");continue;}
   add("exact_goalie_shift_and_goal_"+goal.strength);
  }
 }
 return out;
}
// Retain only one bounded held-goal bundle per ordinary run, using bytes
// already returned by authorized requests. Verified PP candidates and
// unverified goal-strength diagnostics use distinct namespaces/contracts.
// Neither is complete strength reconciliation or a special-teams game.
const candidateBase=(id,diagnostic=false)=>{if(!/^\d{4}02\d{4}$/.test(String(id)))throw Error("goalie_candidate_identity");return BASE+(diagnostic?"/goalie-strength-diagnostics/":"/goalie-candidates/")+id;};
const candidateNames=n=>["pbp",...Array.from({length:n},(_,i)=>"shift"+i),"event","box","landing"];
function replayGoalieCandidate(id,data,at,diagnostic=false){
 const pbp=JSON.parse(data.pbp),expected=toiExpected(pbp,id);
 if(!expected||!(Date.parse(expected.startAt)<Date.parse(at)))throw Error("goalie_candidate_identity");
 const pages=candidateNames(Object.keys(data).length-4).filter(k=>k.startsWith("shift")).map(k=>JSON.parse(data[k]));
 const shifts=validateShiftPages(pages,Number(id)).filter(r=>r.typeCode===517);
 const rec=reconstruct(pbp,shifts);
 try{verifiedSummary(data,pbp,expected,rec,shifts);}catch(e){
  if(e.proofDetail==="goalie_blank_total_pp_blank"&&(diagnostic?e.goalieShiftCandidates?.goal_strength_unverified>0:e.goalieShiftCandidates?.exact_goalie_shift_and_goal_pp>0))return e.goalieShiftCandidates;
 }
 throw Error("goalie_candidate_replay");
}
// This reader proves only the exact still-held candidate, not a complete
// workload. Never expose source contents or use it as a game archive.
async function readHeldGoalieBundle(archive,id,at,diagnostic=false){
 const base=candidateBase(id,diagnostic),rb=await archive.read(base+"/receipt.json",{missingOk:true});
 if(!rb)return null;
 if(!Buffer.isBuffer(rb)||rb.length>8192)throw Error("goalie_candidate_receipt");
 const r=JSON.parse(rb),names=Object.keys(r.sources??{}),count=names.length-4;
 if(r.kind!==(diagnostic?"nhl_goalie_strength_diagnostic_v1":"nhl_goalie_shift_candidate_v1")||(diagnostic?r.diagnosticOnly!==true:r.diagnosticOnly!==undefined)||r.gameId!==String(id)||r.candidateOnly!==true||r.qualified!==false||count<1||count>10||
   JSON.stringify(names)!==JSON.stringify(candidateNames(count))||!digestOk(r.bundleDigest)||sha(Buffer.from(JSON.stringify(r.sources)))!==r.bundleDigest||
   !(Date.parse(r.observedAt)<=Date.parse(r.readbackAt)&&Date.parse(r.readbackAt)<=Date.parse(at))||
   names.some(k=>!digestOk(r.sources[k]?.sha256)||!Number.isSafeInteger(r.sources[k]?.bytes)||r.sources[k].bytes<1||r.sources[k].bytes>2e6)||
   names.reduce((n,k)=>n+r.sources[k].bytes,0)>8e6)throw Error("goalie_candidate_receipt");
 const data={};
 for(const k of names){const x=r.sources[k],b=await archive.read(base+"/"+k+"-"+x.sha256);
  if(!Buffer.isBuffer(b)||b.length!==x.bytes||sha(b)!==x.sha256)throw Error("goalie_candidate_digest");data[k]=b;}
 return {bundleDigest:r.bundleDigest,candidateOnly:true,qualified:false,...(diagnostic?{diagnosticOnly:true}:{}),counts:replayGoalieCandidate(id,data,r.observedAt,diagnostic)};
}
// One distinct diagnostic namespace for the actually observed strength
// mismatch. No diagnostic packet is admissible as a verified PP candidate.
const readGoalieCandidate=(archive,id,at)=>readHeldGoalieBundle(archive,id,at,false);
const readGoalieStrengthDiagnostic=(archive,id,at)=>readHeldGoalieBundle(archive,id,at,true);
async function retainGoalieCandidate(archive,id,pbpBytes,shiftBytes,summary,now,diagnostic=false){
 const data={pbp:pbpBytes,...Object.fromEntries(shiftBytes.map((b,i)=>["shift"+i,b])),event:summary.event,box:summary.box,landing:summary.landing};
 const entries=Object.entries(data),base=candidateBase(id,diagnostic);
 if(!shiftBytes.length||shiftBytes.length>10||entries.some(([,b])=>!Buffer.isBuffer(b)||!b.length||b.length>2e6)||entries.reduce((n,[,b])=>n+b.length,0)>8e6)throw Error("goalie_candidate_size");
 const sources=Object.fromEntries(entries.map(([k,b])=>[k,{sha256:sha(b),bytes:b.length}])),bundleDigest=sha(Buffer.from(JSON.stringify(sources)));
 const kind=diagnostic?"nhl_goalie_strength_diagnostic_v1":"nhl_goalie_shift_candidate_v1",receiptKey=base+"/receipt.json",observedAt=now();
 if(!Number.isFinite(Date.parse(observedAt)))throw Error("goalie_candidate_clock");
 replayGoalieCandidate(id,data,observedAt,diagnostic);
 // First immutable per-game candidate wins. Do not store another variant or
 // repeat writes when the existing receipt is corrupt or conflicts.
 const existing=await readHeldGoalieBundle(archive,id,observedAt,diagnostic);
 if(existing){if(existing.bundleDigest!==bundleDigest)throw Error("goalie_candidate_conflict");return "reused";}
 for(const [name,b] of entries)await immutable(archive,base+"/"+name+"-"+sources[name].sha256,b);
 const readbackAt=now();
 if(!(Date.parse(observedAt)<=Date.parse(readbackAt)))throw Error("goalie_candidate_clock");
 await immutable(archive,receiptKey,Buffer.from(JSON.stringify({kind,gameId:String(id),candidateOnly:true,qualified:false,...(diagnostic?{diagnosticOnly:true}:{}),sources,bundleDigest,observedAt,readbackAt})+"\n"));
 return "stored";
}
function verifiedSummary(raw,pbp,expected,rec,shifts){
 const P=require("../src/nhl-power-play-evidence.cjs"),box=JSON.parse(raw.box),landing=JSON.parse(raw.landing);
 if([box,landing].some(x=>x.gameDate!==pbp.gameDate||["awayTeam","homeTeam"].some(k=>x[k]?.abbrev!==pbp[k].abbrev||x[k]?.score!==pbp[k].score)))throw Error("fallback_game_identity");
 let rows;try{rows=P.parse(raw.event.toString("utf8"),box,landing,expected);}catch(e){
  if(e.proofDetail==="goalie_blank_total_pp_blank")try{e.goalieShiftCandidates=goalieShiftCandidates(pbp,box,landing,shifts);}catch{e.goalieShiftCandidates={goalie_shift_audit_unverified:1};}
  throw e;
 }
 const skaters=rec.players.filter(x=>x.pos!=="G"),roster=new Map();
 for(const r of pbp.rosterSpots){if(roster.has(r.playerId))throw Error("fallback_duplicate_roster");roster.set(r.playerId,r);}
 const sideById=new Map([[pbp.awayTeam.id,pbp.awayTeam.abbrev],[pbp.homeTeam.id,pbp.homeTeam.abbrev]]);
 const byId=new Map(rows.map(r=>[Number(r.playerId),r]));
 const fail=detail=>{throw P.diagnosticError("fallback_strength_reconcile",detail);};
 // The first existing mismatch remains the rejection reason. Report a
 // fixed, counts-only distance and direction so a boundary disagreement
 // can be distinguished from a much larger reconstructed-clock discrepancy.
 const compare=(field,actual,official)=>{
  const delta=actual-official,distance=Math.abs(delta);
  if(!(distance>1))return;
  const e=P.diagnosticError("fallback_strength_reconcile","strength_"+field+"_mismatch");
  if(Number.isSafeInteger(delta))e.strengthMismatchMagnitude=field+"_reconstructed_"+(delta<0?"short":"long")+"_"+(distance===2?"two":distance<=5?"three_to_five":distance<=30?"six_to_thirty":"over_thirty");
  throw e;
 };
 if(rows.length!==36||skaters.length!==36||byId.size!==36)fail("strength_roster_count");
 if(rec.issues.length)fail("strength_reconstruction_issues");
 for(const p of skaters){
  const r=byId.get(p.playerId),ro=roster.get(p.playerId);
  if(!r||!ro)fail("strength_player_missing");
  if(sideById.get(ro.teamId)!==r.team)fail("strength_team_conflict");
  // Player ID and team already match exactly; only the forward spot may differ between official documents.
  if(!P.samePosition(ro.positionCode,p.pos)||!P.samePosition(p.pos,r.position))fail("strength_position_conflict");
  if(![p.total,p.pp,p.pk,p.ev].every(Number.isSafeInteger))fail("strength_clock_invalid");
  compare("total",p.total,r.totalSeconds);
  compare("pp",p.pp,r.ppSeconds);
  compare("pk",p.pk,r.shSeconds);
  compare("ev",p.ev,r.evSeconds);
 }
 if(shifts.some(s=>byId.has(s.playerId)&&roster.get(s.playerId)?.teamId!==s.teamId))fail("strength_shift_team_conflict");
 return {rows,reconciliation:reconcileOfficial(rec.players,new Map(rows.map(r=>[Number(r.playerId),{pp:r.ppSeconds,sh:r.shSeconds}])))};
}
async function retainedSummary(a,expected,at){
 const k="morning/nhl-pp-workload-v1/games/"+expected.eventId,rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb)return null;
 const r=JSON.parse(rb),t=Date.parse(at);
 if(r.kind!=="restricted_nhl_pp_workload_receipt_v1"||!digestOk(r.digest)||!(Date.parse(r.readbackAt)<=t))throw Error("fallback_receipt_unverified");
 const b=await a.read(k+"/"+r.digest+".json");if(!b||sha(b)!==r.digest)throw Error("fallback_archive_digest");
 const p=JSON.parse(b);
 if(p.kind!=="restricted_nhl_pp_workload_v1"||p.gameId!==expected.eventId||Date.parse(p.startAt)!==Date.parse(expected.startAt)||
  JSON.stringify(p.teams)!==JSON.stringify(expected.teams)||!(digestOk(p.positionDigest)||digestOk(p.scheduleDigest))||
  !(Date.parse(expected.startAt)<Date.parse(p.observedAt)&&Date.parse(p.observedAt)<=Date.parse(r.readbackAt)))throw Error("fallback_archive_contract");
 const raw={};for(const name of ["event","box","landing"]){const d=p.digests?.[name];if(!digestOk(d))throw Error("fallback_source_digest");const v=await a.read(k+"/"+name+"-"+d);
  if(!v||v.length>2e6||sha(v)!==d)throw Error("fallback_source_readback");raw[name]=v;}
 return {raw,p,receiptDigest:r.digest,readbackAt:r.readbackAt};
}
// Incremental restricted-storage collection. Regular-season IDs are sequential (YYYY02NNNN). A game is stored once (immutable,
// readback-verified) and never re-requested. Unfinished games and shift charts that are not yet published (total 0) are skipped
// without storing, and a season frontier ends after two consecutive non-final games. Stops on 401/403/429.
const SEASON_GAMES=1312,FINAL=new Set(["FINAL","OFF"]);
const gameKey=id=>BASE+"/"+id+".json";
async function runArchive({archive,client=fetch,seasons=[2026,2025,2024,2023],maxGames=40,maxRequests=200,delayMs=2500,now=()=>new Date().toISOString()}){
 const out={kind:"nhl_special_teams_archive_run_v1",stored:0,alreadyArchived:0,notFinal:0,shiftsNotPublished:0,recentlyUnpublishedSkipped:0,seasonsSkippedForUnpublishedShifts:[],failures:{},requests:0,stoppedBy:null,perSeason:{},
  requestsByStage:{},failuresByStage:{},officialToiFallback:{attempted:0,verified:0,retainedSources:0,liveSources:0,failures:{},failureDetails:{},failureProofDetails:{},strengthMismatchMagnitude:{},goalieShiftCandidates:{},goalieProofRetained:0,goalieProofReused:0,goalieProofRetentionFailed:0,goalieStrengthDiagnosticRetained:0,goalieStrengthDiagnosticReused:0,goalieStrengthDiagnosticRetentionFailed:0},heldGoalieReplay:{probes:0,missing:0,verifiedCandidate:0,verifiedDiagnostic:0,invalid:0,capSkipped:0},http400MarkersVerified:0,recentBadRequestSkipped:0,badRequestMarkerInvalid:0,seasonsYieldedForBadRequests:[]};
 // Unpublished shifts and HTTP 400 have different evidence. A 400 is not proof a game or stat is absent.
 const RETRY_DAYS=3,UNPUBLISHED_STREAK=10,BAD_REQUEST_LIMIT=3,BAD_REQUEST_MS=72*3600000,day=d=>String(d).slice(0,10);
 const sourceStages=new Set(["pbp","shifts","official_toi"]);
 const recentNoShifts=async id=>{for(let k=0;k<RETRY_DAYS;k++){const d=day(new Date(Date.parse(now())-k*86400000).toISOString());if(await archive.read(BASE+"/noshifts/"+id+"-"+d+".json",{missingOk:true}))return true;}return false;};
 const badKey=(id,d)=>BASE+"/http400/"+id+"-"+d+".json";
 const badReceipt=async id=>{
  const ts=Date.parse(now());if(!Number.isFinite(ts))throw Error("invalid_archive_clock");
  // Check the four UTC dates that could intersect the last 72 hours. No marker is a game archive.
  for(let k=0;k<=RETRY_DAYS;k++){
   const d=day(new Date(ts-k*86400000).toISOString()),b=await archive.read(badKey(id,d),{missingOk:true});if(b===null||b===undefined)continue;
   try{
    if(!Buffer.isBuffer(b)||b.length>4096)throw Error("invalid_marker");
    const r=JSON.parse(b),checked=Date.parse(r.checkedAt),retry=Date.parse(r.retryAfter);
    if(r.kind!=="nhl_special_teams_http400_hold_v1"||r.gameId!==String(id)||r.status!==400||!sourceStages.has(r.stage)||
     !Number.isFinite(checked)||checked>ts||day(r.checkedAt)!==d||day(new Date(checked).toISOString())!==d||retry!==checked+BAD_REQUEST_MS)throw Error("invalid_marker");
    if(ts<retry)return r.stage==="official_toi"?"recent_official_toi":"recent";
   }catch{return "invalid";}
  }
  return null;
 };
 const writeBadReceipt=async(id,stage)=>{
  const checkedAt=now(),checked=Date.parse(checkedAt);if(!Number.isFinite(checked))throw Error("invalid_archive_clock");
  const retryAfter=new Date(checked+BAD_REQUEST_MS).toISOString();
  await immutable(archive,badKey(id,day(new Date(checked).toISOString())),Buffer.from(JSON.stringify({kind:"nhl_special_teams_http400_hold_v1",gameId:String(id),stage,status:400,checkedAt,retryAfter})+"\n"));
  out.http400MarkersVerified++;
 };
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 const call=async(stage,url,{raw=false}={})=>{if(out.requests>=maxRequests){out.stoppedBy="request_cap";throw new Diag("request_cap",{});}
  if(out.requests&&delayMs)await pause(delayMs);out.requests++;out.requestsByStage[stage]=(out.requestsByStage[stage]??0)+1;
  try{return await (raw?getRaw:getJson)(client,url);}catch(e){if(/^http_(401|403|429)$/.test(e.message))out.stoppedBy=e.message;throw e;}};
 const failure=(stage,k)=>{out.failures[k]=(out.failures[k]??0)+1;const s=out.failuresByStage[stage]??={};s[k]=(s[k]??0)+1;};
 for(const season of seasons){
  const ps=out.perSeason[season]={stored:0,already:0};let nonFinal=0,unpublished=0,bad=0,heldGoalieProbes=0;
  for(let n=1;n<=SEASON_GAMES;n++){
   if(out.stoppedBy||out.stored>=maxGames)return out;
   const id=season*1e6+20000+n;
   if(await archive.read(gameKey(id),{missingOk:true})){out.alreadyArchived++;ps.already++;continue;}
   if(await recentNoShifts(id)){out.recentlyUnpublishedSkipped++;if(++unpublished>=UNPUBLISHED_STREAK){out.seasonsSkippedForUnpublishedShifts.push(season);break;}continue;}
   const hold=await badReceipt(id);
   if(hold==="recent"||hold==="recent_official_toi"){
    out.recentBadRequestSkipped++;
    // Use the ordinary hold traversal to rehash/replay already retained
    // goalie proof. Up to 12 small locator probes per season and one
    // nonempty bundle (or invalid read) per run; never request a source,
    // rewrite a hold, or convert a diagnostic into a completed game.
    if(hold==="recent_official_toi"){
     const d=out.heldGoalieReplay;
     if(heldGoalieProbes>=12||d.verifiedCandidate+d.verifiedDiagnostic+d.invalid>0)d.capSkipped++;
     else{
      heldGoalieProbes++;d.probes++;
      try{
       const candidate=await readGoalieCandidate(archive,id,now());
       if(candidate)d.verifiedCandidate++;
       else if(await readGoalieStrengthDiagnostic(archive,id,now()))d.verifiedDiagnostic++;
       else d.missing++;
      }catch{d.invalid++;}
     }
    }
    continue;
   }
   if(hold==="invalid"){out.badRequestMarkerInvalid++;failure("archive","http400_marker_invalid");continue;}
   let stage="pbp";
   try{
    const [pbp,pbpBytes]=await (async()=>{const b=await call(stage,officialPbpUrl(id),{raw:true});return [JSON.parse(b),b.length<=2e6?b:null];})();
    if(!FINAL.has(pbp.gameState)){out.notFinal++;if(++nonFinal>=2)break;continue;}
    nonFinal=0;
    const pages=[],shiftBytes=[];let loaded=0,total=null,retentionBytes=pbpBytes?.length??8e6;
    for(let i=0;i<10;i++){stage="shifts";const b=await call(stage,officialShiftsUrl(id,{start:loaded,limit:500}),{raw:true}),p=JSON.parse(b);retentionBytes+=b.length;shiftBytes.push(b.length<=2e6&&retentionBytes<=8e6?b:null);
     if(!Number.isSafeInteger(p.total)||!Array.isArray(p.data))throw new Diag("shift_schema",{});
     if(total===0){break;}total=p.total;if(total===0){out.shiftsNotPublished++;pages.length=0;stage="archive";
      await immutable(archive,BASE+"/noshifts/"+id+"-"+day(now())+".json",Buffer.from(JSON.stringify({gameId:String(id),checkedAt:now()})+"\n"));break;}
     loaded+=p.data.length;pages.push(p);if(p.data.length===0||loaded>=total)break;}
    if(!pages.length){if(++unpublished>=UNPUBLISHED_STREAK){out.seasonsSkippedForUnpublishedShifts.push(season);break;}continue;}
    unpublished=0;stage="shift_validation";
    const rows=validateShiftPages(pages,id).filter(r=>r.typeCode===517),rec=reconstruct(pbp,rows);
    stage="official_toi";let rc,officialTotalsSource="nhl_skater_timeonice",officialTotalsEvidence=null;
    try{rc=reconcileOfficial(rec.players,parseToi(await call(stage,toiUrl(id))));}catch(e){
     const expected=toiExpected(pbp,id);
     if(e.message!=="http_400"||out.stoppedBy||!expected||!(Date.parse(expected.startAt)<Date.parse(now())))throw e;
     const diag=out.officialToiFallback;diag.attempted++;
     let raw;try{
      const existing=await retainedSummary(archive,expected,now());
      if(existing)raw=existing.raw;
      else{
       raw={};const urls=require("./collect-nhl-power-play-workload.cjs").urls(String(id));
       for(const [name,url] of Object.entries(urls)){
        const b=await call("official_toi_fallback_"+name,url,{raw:true});if(!b.length||b.length>2e6)throw Error("fallback_source_size");raw[name]=b;
       }
      }
      // retainedSummary already verifies the exact final instant against PBP.
      // Preserve the as-issued spelling for byte-exact normalized row replay.
      const proof=verifiedSummary(raw,pbp,existing?{...expected,startAt:existing.p.startAt}:expected,rec,rows);
      if(existing&&JSON.stringify(existing.p.rows)!==JSON.stringify(proof.rows))throw Error("fallback_archive_reparse");
      const digests=Object.fromEntries(Object.entries(raw).map(([name,b])=>[name,sha(b)]));
      if(!existing)for(const [name,b] of Object.entries(raw))await immutable(archive,BASE+"/official-totals/"+id+"/"+name+"-"+digests[name],b);
      rc=proof.reconciliation;officialTotalsSource="nhl_verified_event_summary";
      officialTotalsEvidence={digests,...(existing?{receiptDigest:existing.receiptDigest,receiptReadbackAt:existing.readbackAt}:{}),source:existing?"retained_verified_pp_workload":"official_event_summary_box_landing"};
      diag.verified++;diag[existing?"retainedSources":"liveSources"]++;failure("official_toi","http_400");
     }catch(f){const k=/^[a-z0-9_]+$/.test(f.message)?f.message:"fallback_unverified";diag.failures[k]=(diag.failures[k]??0)+1;require("../src/nhl-power-play-evidence.cjs").countFailureDetail(diag.failureDetails,f,diag.failureProofDetails);if(f.message==="fallback_strength_reconcile"&&/^(total|pp|pk|ev)_reconstructed_(short|long)_(two|three_to_five|six_to_thirty|over_thirty)$/.test(f.strengthMismatchMagnitude??""))diag.strengthMismatchMagnitude[f.strengthMismatchMagnitude]=(diag.strengthMismatchMagnitude[f.strengthMismatchMagnitude]??0)+1;for(const [k,v] of Object.entries(f.goalieShiftCandidates??{}))diag.goalieShiftCandidates[k]=(diag.goalieShiftCandidates[k]??0)+v;if(!out.stoppedBy&&raw&&(f.goalieShiftCandidates?.exact_goalie_shift_and_goal_pp>0||f.goalieShiftCandidates?.goal_strength_unverified>0)&&diag.goalieProofRetained+diag.goalieProofReused+diag.goalieProofRetentionFailed+diag.goalieStrengthDiagnosticRetained+diag.goalieStrengthDiagnosticReused+diag.goalieStrengthDiagnosticRetentionFailed===0){
       const diagnostic=!(f.goalieShiftCandidates?.exact_goalie_shift_and_goal_pp>0),prefix=diagnostic?"goalieStrengthDiagnostic":"goalieProof";
       try{const disposition=await retainGoalieCandidate(archive,id,pbpBytes,shiftBytes,raw,now,diagnostic);diag[prefix+(disposition==="stored"?"Retained":"Reused")]++;}catch{diag[prefix+"RetentionFailed"]++;}
      }if(out.stoppedBy)throw f;throw e;}
    }
    stage="archive";const bytes=Buffer.from(JSON.stringify({kind:"nhl_special_teams_game_v1",gameId:String(id),observedAt:now(),source:officialTotalsSource==="nhl_skater_timeonice"?"official NHL play-by-play, shiftcharts and skater timeonice":"official NHL play-by-play, shiftcharts and exact verified Event Summary",...rec,reconciliation:rc,officialTotalsSource,...(officialTotalsEvidence?{officialTotalsEvidence}:{})})+"\n");
    await immutable(archive,gameKey(id),bytes);out.stored++;ps.stored++;
   }catch(e){
    if(e.message==="request_cap"&&out.stoppedBy)return out;
    const k=/^http_\d+$/.test(e.message)&&sourceStages.has(stage)?e.message:stage==="official_toi"?(e.message==="toi_incomplete"?e.message:"toi_failed"):
     e.message==="shift_schema"?e.message:stage==="shift_validation"&&/Incomplete|Unverified|Invalid|Changing/.test(e.message)?"shift_validation":"collection_failed";
    failure(stage,k);if(out.stoppedBy)return out;
    if(k==="http_400"){
     try{await writeBadReceipt(id,stage);}catch{failure("archive","http400_marker_write_failed");}
     if(++bad>=BAD_REQUEST_LIMIT){out.seasonsYieldedForBadRequests.push(season);break;}
    }
   }
  }
 }
 return out;
}
async function probe(client,id){
 const urls={pbp:officialPbpUrl(id),shifts:officialShiftsUrl(id,{limit:5}),
  toiGame:"https://api.nhle.com/stats/rest/en/skater/timeonice?isAggregate=false&isGame=true&limit=3&cayenneExp="+encodeURIComponent("gameId="+id),
  boxscore:"https://api-web.nhle.com/v1/gamecenter/"+id+"/boxscore"};
 const out={};for(const [k,u] of Object.entries(urls)){try{const j=await getJson(client,u);out[k]={ok:true,keys:Object.keys(j).slice(0,12),sample:Array.isArray(j.data)&&j.data[0]?Object.keys(j.data[0]):undefined};}catch(e){out[k]={ok:false,error:e.message};}}
 return out;
}
async function run(root,{client=fetch,limit=15,mode="collect",ids,delayMs=0}={}){
 const list=ids??gameIds(root,limit);
 if(mode==="probe")return {kind:"nhl_special_teams_probe_v1",game:list[0]??null,endpoints:list[0]?await probe(client,Number(list[0])):{}};
 const games=[],failures={},res0={};
 const pause=ms=>new Promise(r=>setTimeout(r,ms));let denied=false;
 for(const g of list){if(denied)break;if(delayMs)await pause(delayMs);try{const id=Number(g),pbp=await getJson(client,officialPbpUrl(id)),sh=await shifts(client,id),rec=reconstruct(pbp,sh);let rc=null;try{rc=reconcileOfficial(rec.players,await officialToi(client,id));}catch(e){rc={error:/^(http_\d+|toi_incomplete)$/.test(e.message)?e.message:"toi_failed"};}games.push({gameId:g,...rec,reconciliation:rc});}
  catch(e){if(e.detail){(res0.diagnostics??=[]).push({game:g,code:e.message.slice(0,60),...e.detail});}if(/^http_(429|403|401)$/.test(e.message))denied=true;const k=/^(http_\d+|Invalid NHL shiftchart.*|Incomplete NHL shiftchart pagination|Unverified NHL shiftchart.*|Missing official shiftchart pages)$/.test(e.message)?e.message.slice(0,60):/JSON|Unexpected/.test(e.message)?"parse_error":"collection_failed";failures[k]=(failures[k]??0)+1;}}
 return {kind:"nhl_special_teams_collection_v1",requestedGames:list.length,games,failures,diagnostics:res0.diagnostics??[],officialTotalsReconciled:games.some(x=>x.reconciliation&&!x.reconciliation.error)};
}
function summarize(res){
 const g=res.games??[],rates=g.map(x=>x.situation.rate).filter(x=>x!==null);
 return {games:g.length,requested:res.requestedGames,failures:res.failures,skaterRows:g.reduce((n,x)=>n+x.players.length,0),
  gamesWithIssues:g.filter(x=>x.issues.length).length,situationAgreementMin:rates.length?Math.min(...rates):null,
  situationAgreementMean:rates.length?Math.round(rates.reduce((a,b)=>a+b,0)/rates.length*1e4)/1e4:null,
  failureDiagnostics:res.diagnostics??[],reconciliation:(()=>{const r=g.map(x=>x.reconciliation).filter(x=>x&&!x.error);const sum=k=>r.reduce((n,x)=>n+(x[k]??0),0),m=sum("matched");return {goaliesExcluded:sum("goaliesExcluded"),unknownPosition:sum("unknownPosition"),games:r.length,errors:g.filter(x=>x.reconciliation?.error).length,matched:m,missingOfficial:sum("missingOfficial"),exactShare:m?Math.round(sum("exact")/m*1e4)/1e4:null,within2sShare:m?Math.round(sum("within2s")/m*1e4)/1e4:null,meanAbsSeconds:m?Math.round(r.reduce((n,x)=>n+x.meanAbsSeconds*x.matched,0)/m*100)/100:null,worstGameMeanAbs:r.length?Math.max(...r.map(x=>x.meanAbsSeconds??0)):null};})(),gamesWithPP:g.filter(x=>x.ppSegmentSeconds>0).length,officialTotalsReconciled:res.officialTotalsReconciled};
}
if(require.main===module&&process.argv[2]==="archive"){
 runArchive({archive:archiveFrom(process.env),maxGames:Math.min(Number(process.argv[3]||40),60)}).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error("special-teams archive unavailable");process.exitCode=1;});
}else if(require.main===module){
 const mode=process.argv[2]||"collect",limit=Number(process.argv[3]||15),outFile=process.argv[4];
 run(process.cwd(),{mode,limit,delayMs:2500}).then(r=>{if(mode==="probe"){console.log(JSON.stringify(r));return;}
  if(outFile){const b=Buffer.from(JSON.stringify(r));fs.writeFileSync(outFile,b);}
  console.log(JSON.stringify({...summarize(r),digest:sha(Buffer.from(JSON.stringify(r)))}));}).catch(()=>{console.error("special-teams collection unavailable");process.exitCode=1;});
}
module.exports={readGoalieCandidate,readGoalieStrengthDiagnostic,goalieShiftCandidates,runArchive,gameKey,run,reconstruct,reconcileOfficial,summarize,gameIds,probe};

