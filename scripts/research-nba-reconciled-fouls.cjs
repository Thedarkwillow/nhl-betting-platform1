"use strict";
// Read already-authorized ESPN PF evidence reconciled to official NBA final identities.
// No new source calls. Official box confirms identity/points/minutes, NOT the PF value.
const {createHash}=require("node:crypto"),dt=Date.parse;
const sha=b=>createHash("sha256").update(b).digest("hex"),buf=x=>Buffer.from(JSON.stringify(x)+"\n"),base="morning/nba-espn-history-v1",outBase="morning/nba-espn-foul-research-v1";
const count=x=>Number.isSafeInteger(x)&&x>=0,hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const Draws=require("../src/nba-explicit-foul-draws.cjs");
const H=3600000,teamCode=x=>/^[A-Z]{2,3}$/.test(x??""),slotAt=ms=>new Date(ms).toISOString().slice(0,13).replace("T","/");
const indexKey=(time,team)=>outBase+"/team-index/"+slotAt(time)+"/"+team+".json";
const starterIndexKey=(time,team)=>outBase+"/starter-index/"+slotAt(time)+"/"+team+".json";
function minutes(x){
 // Official archived boxes use numeric minute totals, including fractional
 // minutes. Do not coerce null/booleans/ambiguous strings into a measured value.
 if(typeof x==="number")return Number.isFinite(x)&&x>=0?x:null;
 const m=/^(\d+):(\d{2})$/.exec(String(x??""));return m&&+m[2]<60?+m[1]+ +m[2]/60:/^\d+$/.test(String(x??""))?+x:null;
}
function reconcile(d,t,asOf){
 if(d.kind!=="nba_espn_reconciled_game_v1"||String(d.gameId)!==String(t.gameId)||dt(d.startAt)!==dt(t.startAt)||!(dt(d.startAt)<dt(d.observedAt)&&dt(d.observedAt)<dt(asOf))||!hash(d.responseSha256)||d.home!==t.home||d.away!==t.away||!Array.isArray(d.players)||t.doc?.kind!=="nba_official_web_final_history_v1"||!Array.isArray(t.doc.rows))throw Error("foul_game_identity");
 const rows=[],seen=new Set(),off=t.doc.rows.filter(x=>x.appeared===true);
 for(const side of ["home","away"]){
  const team=t[side],ps=d.players.filter(x=>x.team===team),os=off.filter(x=>x.team===team&&x.home===(side==="home"));
  if(!ps.length||ps.length!==os.length||d.teams?.[side]?.team!==team)throw Error("foul_roster");
  let pf=0,pts=0;
  for(const p of ps){const id=String(p.playerId),matches=os.filter(x=>String(x.playerId)===id),o=matches[0],m=minutes(o?.minutes);
   // Same fail-closed conditions, but distinguish the actual mismatch so an
   // archived receipt is not blindly retried or treated as absent evidence.
   if(!/^\d+$/.test(id))throw Error("foul_player_identity_id_invalid");
   if(seen.has(id))throw Error("foul_player_identity_duplicate");
   if(matches.length!==1)throw Error("foul_player_identity_official_member_count");
   if(!count(p.pf))throw Error("foul_player_identity_pf_invalid");
   if(!count(p.pts)||p.pts!==o.points)throw Error("foul_player_identity_points");
   if(!count(p.tpm)||p.tpm!==o.threePointersMade)throw Error("foul_player_identity_threes");
   // ESPN can display zero whole minutes for an appearing player. A zero
   // alone is not exposure: require the exact official appeared row with
   // explicitly positive sub-minute time, without widening the minute tolerance.
   const officialSubMinute=p.minutes===0&&m!==null&&m>0&&m<1;
   if(!Number.isFinite(p.minutes)||p.minutes<=0&&!officialSubMinute)throw Error("foul_player_identity_espn_minutes");
   if(m===null)throw Error("foul_player_identity_official_minutes");
   // The source collector reconciles the unrounded parsed clock, then stores
   // a two-decimal feature value. Preserve that exact earlier test for newly
   // captured receipts without accepting any rounded-only historical mismatch.
   const hasPrecision=Object.hasOwn(p,"sourceMinutesUnrounded"),sourceMinutes=hasPrecision?p.sourceMinutesUnrounded:p.minutes;
   if(hasPrecision&&(!Number.isFinite(sourceMinutes)||sourceMinutes<0||Math.round(sourceMinutes*100)/100!==p.minutes))throw Error("foul_player_identity_source_minutes");
   const delta=Math.abs(m-sourceMinutes);
   if(delta>1)throw Object.assign(Error("foul_player_identity_minutes_mismatch"),{minuteReplayDetail:hasPrecision?"exact_source_outside_tolerance":delta<=1.00500000001?"legacy_rounding_boundary_possible":"legacy_difference_exceeds_rounding"});
   seen.add(id);pf+=p.pf;pts+=p.pts;
   rows.push({playerId:id,team,minutes:officialSubMinute?m:p.minutes,minutesSource:officialSubMinute?"official_positive_subminute_espn_zero":"espn_box",personalFouls:p.pf,foulsDrawn:null,eventId:String(t.gameId),startAt:t.startAt,observedAt:d.observedAt});
  }
  if(pf!==d.teams[side].pf||pts!==d.teams[side].pts||pts!==os.reduce((n,p)=>n+p.points,0))throw Error("foul_box_totals");
 }
 if(rows.length!==d.players.length||rows.length!==off.length)throw Error("foul_roster");
 const draws=Draws.completeDraws(d.foulDrawEvidence,d.players);
 if(draws)for(const r of rows)r.explicitFoulDraws=draws.get(r.playerId);
 return rows;
}
// Explicit historical starter flags are a separate workload covariate. The
// exact official final independently verifies roster, box totals and minutes,
// not the starter designation. Never infer five positions or current actives.
function starterRolesFromReconciled(d,t,reconciled,diagnose){
 const out=[],states=[];
 for(const tm of [t.home,t.away]){
  const source=d.players.filter(x=>x.team===tm),ids=source.filter(p=>p.starter===true).map(p=>p.playerId);
  let reason=null;
  if(ids.length!==5)reason="explicit_five_count";
  else if(new Set(ids).size!==5||ids.some(id=>typeof id!=="string"||!/^\d+$/.test(id)))reason="starter_identity_invalid";
  else if(ids.some(id=>reconciled.filter(r=>r.team===tm&&r.playerId===id&&r.minutes>0).length!==1))reason="starter_reconciled_exposure";
  else if(ids.some(id=>t.doc.rows.filter(r=>r.team===tm&&String(r.playerId)===id&&r.appeared===true&&(minutes(r.minutes)??0)>0).length!==1))reason="starter_official_exposure";
  states.push({team:tm,reason});
  if(!reason)out.push({eventId:String(t.gameId),team:tm,startAt:t.startAt,starterIds:ids.slice().sort(),source:"espn_final_explicit_starters_official_roster_reconciled"});
 }
 // Counts only: do not change the existing two-team packet acceptance.
 for(const state of states)diagnose?.(state.team,state.reason,out.length===2);
 return out.length===2?out:[];
}
const historicalStarterRoles=(d,t,asOf)=>starterRolesFromReconciled(d,t,reconcile(d,t,asOf));
// Within the existing cap, allocate the newest game candidates across the
// eligible teams with the fewest allocated games first. Preserve strict
// near-team precedence in mixed scopes; never replace a recent rate profile
// with an older starter-only cohort. A candidate can serve both clubs.
function balanceTargets(ordered,teams,priority,cap){
 if(!Number.isSafeInteger(cap)||cap<1)return ordered;
 const result=[],picked=new Set(),counts=new Map([...teams].map(t=>[t,0]));
 const add=t=>{result.push(t);picked.add(String(t.gameId));for(const tm of new Set([t.home,t.away]))if(counts.has(tm))counts.set(tm,counts.get(tm)+1);};
 const groups=priority.size?[{pool:ordered.filter(t=>priority.has(t.home)||priority.has(t.away)),clubs:[...priority]},{pool:ordered.filter(t=>!priority.has(t.home)&&!priority.has(t.away)),clubs:[...teams].filter(t=>!priority.has(t))}]:[{pool:ordered,clubs:[...teams]}];
 for(const {pool,clubs} of groups){
  while(result.length<cap){
   // Each club's next candidate is its newest remaining game in this group.
   const candidates=clubs.filter(tm=>(counts.get(tm)??0)<8).flatMap(tm=>{const t=pool.find(t=>!picked.has(String(t.gameId))&&(t.home===tm||t.away===tm));return t?[{tm,t}]:[];});
   if(!candidates.length)break;
   candidates.sort((a,b)=>(counts.get(a.tm)??0)-(counts.get(b.tm)??0)||dt(b.t.startAt)-dt(a.t.startAt)||String(a.t.gameId).localeCompare(String(b.t.gameId))||a.tm.localeCompare(b.tm));
   add(candidates[0].t);
  }
  // Preserve near-team precedence, and keep unused recent games in order.
  for(const t of pool)if(!picked.has(String(t.gameId)))add(t);
 }
 return result;
}
async function run(a,events,{clock=()=>new Date().toISOString(),targets,store,protectedWindow,maxGames=60,priorityTeams=[],archiveOnly=false}={}){
 targets??=()=>require("./collect-nba-espn-history.cjs").targets(require("node:path").join(__dirname,".."));
 store??=require("./morning-board-identity-join.cjs").immutable;protectedWindow??=require("./challenger-pregame-snapshot.cjs").protectedWindow;
 const at=clock(),report={status:"source_attempts_completed",candidateGames:0,readbackGames:0,playerGames:0,officialSubMinutePlayerGames:0,playersWithFiveGames:0,completeFoulDrawGames:0,playersWithFiveExplicitFoulDrawGames:0,foulDrawAudit:{byStatus:{},candidatePlays:0,observedAttributedEvents:0,expectedPersonalFouls:0,held:{}},missingArchive:0,invalid:{},minuteReplayDetails:{},requests:0,paidRequests:0};
 if(protectedWindow(dt(at)))return {...report,status:"protected_window_skip"};
 const teams=new Set(events.filter(e=>e.sport==="NBA"&&dt(e.startAt)>dt(at)+900000).flatMap(e=>e.teams.map(t=>t.code)));
 const rows=[],sources=[],starterRoles=[],seen=new Set(),attemptedTeams=new Set(),readbackTeams=new Set();
 // Preserve the original recent-first near-team order before allocating
 // any unused portion of the same maxGames budget to farther NBA teams.
 const priority=new Set(priorityTeams.filter(t=>teams.has(t))),preferred=t=>Number(priority.has(t.home)||priority.has(t.away));
 const ts=targets().filter(t=>/^\d+$/.test(String(t.gameId))&&(teams.has(t.home)||teams.has(t.away))&&dt(t.startAt)<dt(at)&&dt(t.startAt)>dt(at)-45*86400000).sort((a,b)=>preferred(b)-preferred(a)||dt(b.startAt)-dt(a.startAt));
 // In an archive-only hour the same recent-first pool would otherwise
 // displace all older explicit starter evidence in the bounded history reader.
 // Rotate up to three distinct cohorts inside the same game cap; near-game
 // and mixed priority scans continue recent-first. Older cohorts publish
 // only starter roles, never a less-recent foul-rate index.
 const rotating=archiveOnly===true&&priority.size===0&&Number.isSafeInteger(maxGames)&&maxGames>0;
 const unique=[],targetSeen=new Set();
 for(const t of ts){const id=String(t.gameId);if(targetSeen.has(id))continue;targetSeen.add(id);unique.push(t);}
 const ordered=balanceTargets(unique,teams,priority,maxGames);
 const cohortCount=rotating?Math.min(3,Math.max(1,Math.ceil(ordered.length/maxGames))):1;
 const offset=(Math.floor(dt(at)/H)%cohortCount)* (rotating?maxGames:0),starterOnly=offset>0;
 report.starterCohortCount=cohortCount;report.starterCohortOffset=offset;report.starterOnlyHistory=starterOnly;
 report.scopedTeams=teams.size;report.targetPoolGames=targetSeen.size;
 report.targetPoolTeams=new Set(ts.flatMap(t=>[t.home,t.away]).filter(t=>teams.has(t))).size;
 report.starterTeamProof={candidates:0,exactFive:0,heldByOpponent:0,rejected:{}};
 const countStarter=(tm,reason,complete)=>{if(!teams.has(tm))return;const q=report.starterTeamProof;q.candidates++;if(reason)q.rejected[reason]=(q.rejected[reason]??0)+1;else{q.exactFive++;if(!complete)q.heldByOpponent++;}};
 for(const t of ordered.slice(offset)){
  if(report.candidateGames>=maxGames||protectedWindow(dt(clock())))break;if(seen.has(String(t.gameId)))continue;seen.add(String(t.gameId));report.candidateGames++;for(const tm of [t.home,t.away])if(teams.has(tm))attemptedTeams.add(tm);
  try{const m=await a.read(base+"/done/"+t.gameId+".json",{missingOk:true});if(!m){report.missingArchive++;continue;}const marker=JSON.parse(m);
   if(String(marker.gameId)!==String(t.gameId)||typeof marker.key!=="string"||!marker.key.startsWith(base+"/games/"+t.startAt.slice(0,7)+"/"+t.gameId+"-"))throw Error("foul_marker");
   const raw=await a.read(marker.key,{missingOk:true});if(!raw||!marker.key.endsWith("-"+sha(raw).slice(0,16)+".json"))throw Error("foul_digest");
   const d=JSON.parse(raw),rr=reconcile(d,t,at);if(marker.players!==rr.length)throw Error("foul_marker_roster");
   sources.push({eventId:String(t.gameId),espnDocSha256:sha(raw),officialDocSha256:sha(buf(t.doc))});rows.push(...rr.filter(x=>teams.has(x.team)));starterRoles.push(...starterRolesFromReconciled(d,t,rr,countStarter).filter(x=>teams.has(x.team)));report.readbackGames++;const completeDraw=rr.every(x=>count(x.explicitFoulDraws));if(completeDraw)report.completeFoulDrawGames++;Draws.auditEvidence(d.foulDrawEvidence,completeDraw,report.foulDrawAudit);for(const tm of rr.map(x=>x.team))if(teams.has(tm))readbackTeams.add(tm);
  }catch(e){const k=/^[a-z_]+$/.test(e.message)?e.message:"foul_archive_invalid";report.invalid[k]=(report.invalid[k]??0)+1;
   if(k==="foul_player_identity_minutes_mismatch"&&["exact_source_outside_tolerance","legacy_rounding_boundary_possible","legacy_difference_exceeds_rounding"].includes(e.minuteReplayDetail)){
    const detail=e.minuteReplayDetail;report.minuteReplayDetails[detail]=(report.minuteReplayDetails[detail]??0)+1;
   }}
 }
 report.attemptedTeams=attemptedTeams.size;report.readbackTeams=readbackTeams.size;report.historicalStarterUniqueTeams=new Set(starterRoles.map(x=>x.team)).size;
 report.playerGames=rows.length;report.officialSubMinutePlayerGames=rows.filter(r=>r.minutesSource==="official_positive_subminute_espn_zero").length;const groups=new Map();
 for(const r of rows){const k=JSON.stringify([r.playerId,r.team]);(groups.get(k)??groups.set(k,[]).get(k)).push(r);}
 const rates=[];if(!starterOnly)for(const rs of groups.values()){
  rs.sort((a,b)=>dt(b.startAt)-dt(a.startAt));const q=rs.slice(0,20);if(q.length<5)continue;const mins=q.reduce((n,x)=>n+x.minutes,0);
  const complete=q.filter(x=>count(x.explicitFoulDraws)),minutes=complete.reduce((n,x)=>n+x.minutes,0),draws=complete.reduce((n,x)=>n+x.explicitFoulDraws,0);
  const rate={playerId:q[0].playerId,team:q[0].team,games:q.length,minutes:mins,officialSubMinuteGames:q.filter(x=>x.minutesSource==="official_positive_subminute_espn_zero").length,personalFoulsPer36:36*q.reduce((n,x)=>n+x.personalFouls,0)/mins,foulsDrawnPer36:null,eventIds:q.map(x=>x.eventId)};
  if(complete.length>=5&&minutes>0){rate.explicitFoulDraws={kind:Draws.KIND,games:complete.length,minutes,draws,per36:36*draws/minutes,eventIds:complete.map(x=>x.eventId)};report.playersWithFiveExplicitFoulDrawGames++;}
  rates.push(rate);
 }
 report.playersWithFiveGames=rates.length;report.historicalStarterTeams=starterRoles.length;report.historicalStarterGames=new Set(starterRoles.map(x=>x.eventId)).size;
 if((!rates.length&&!starterRoles.length)||protectedWindow(dt(clock())))return report;
 const raw=buf({kind:"restricted_nba_espn_foul_research_v1",asOf:at,source:"ESPN observed personal fouls, official NBA final identity and box totals reconciled; PF not independently repeated",researchOnly:true,sources,rates,starterRoles}),digest=sha(raw),key=outBase+"/"+at.slice(0,10)+"/"+digest+".json";
 await store(a,key,raw);if(!raw.equals(Buffer.from(await a.read(key))))throw Error("foul_readback");
 const readbackAt=clock();if(protectedWindow(dt(readbackAt)))return {...report,status:"foul_payload_verified_without_index"};
 const receipt=buf({kind:"restricted_nba_foul_profile_receipt_v1",asOf:at,readbackAt,digest});
 await store(a,key.replace(/\.json$/,"-receipt.json"),receipt);
 if(!receipt.equals(Buffer.from(await a.read(key.replace(/\.json$/,"-receipt.json")))))throw Error("foul_receipt_readback");
 const indexAt=clock();let indexedTeams=0,existingTeamSlots=0,starterIndexedTeams=0,starterExistingTeamSlots=0;
 for(const team of [...new Set(rates.map(r=>r.team))].sort()){
  if(!teamCode(team)||protectedWindow(dt(clock())))break;
  const idx=buf({kind:"restricted_nba_foul_profile_team_index_v1",team,digest,asOf:at,readbackAt,indexAt});
  const ik=indexKey(dt(indexAt),team);
  if(!await a.putIfAbsent(ik,idx)){existingTeamSlots++;continue;}
  if(!idx.equals(Buffer.from(await a.read(ik))))throw Error("foul_team_index_readback");indexedTeams++;
 }
 // Separate pointers mean a starter-only team cannot replace a foul-rate index.
 for(const team of [...new Set(starterRoles.map(r=>r.team))].sort()){
  if(!teamCode(team)||protectedWindow(dt(clock())))break;
  const idx=buf({kind:"restricted_nba_starter_profile_team_index_v1",team,digest,asOf:at,readbackAt,indexAt});
  const ik=starterIndexKey(dt(indexAt),team);
  if(!await a.putIfAbsent(ik,idx)){starterExistingTeamSlots++;continue;}
  if(!idx.equals(Buffer.from(await a.read(ik))))throw Error("starter_team_index_readback");starterIndexedTeams++;
 }
 return {...report,status:"research_receipt_readback_verified",digest,readbackAt,indexAt,indexedTeams,existingTeamSlots,starterIndexedTeams,starterExistingTeamSlots};
}
// Query one team at a fixed original offer clock. Bounded to 24 hours; never
// reuse a later archive or substitute a different team. An invalid existing
// index is a hard failure, not permission to silently use older evidence.
async function readIndexedTeam(a,team,asOf,starters,{history=false,profileMemo=null}={}){
 const index=starters?starterIndexKey:indexKey,indexKind=starters?"restricted_nba_starter_profile_team_index_v1":"restricted_nba_foul_profile_team_index_v1";
 const at=dt(asOf);if(!teamCode(team)||!Number.isFinite(at))throw Error("foul_team_clock");
 // Historical starter profiles are immutable and may be complementary
 // across bounded mixed-team collection slots. Only this opt-in reader
 // inspects at most six preceding index hours after the newest valid proof,
 // at most three distinct packets, within the original 24-hour window.
 const union=starters&&history===true,starterRows=new Map(),seenPackets=new Set();let firstHour=null;
 const readProfile=async k=>{
  if(!profileMemo)return a.read(k,{missingOk:true});
  if(!profileMemo.has(k))profileMemo.set(k,a.read(k,{missingOk:true}));
  return profileMemo.get(k);
 };
 for(let h=0;h<=24&&(firstHour===null||h<=firstHour+6);h++){
  const slot=at-h*H,ik=index(slot,team),b=await a.read(ik,{missingOk:true});if(!b)continue;
  const i=JSON.parse(b);
  if(i.kind!==indexKind||i.team!==team||!hash(i.digest)||!(dt(i.asOf)<=dt(i.readbackAt)&&dt(i.readbackAt)<=dt(i.indexAt))||index(dt(i.indexAt),team)!==ik)throw Error("foul_team_index_contract");
  if(dt(i.indexAt)>=at||dt(i.readbackAt)<at-24*H)continue;
  const k=outBase+"/"+i.asOf.slice(0,10)+"/"+i.digest+".json",receipt=await readProfile(k.replace(/\.json$/,"-receipt.json")),raw=await readProfile(k);
  if(!receipt||!raw||sha(raw)!==i.digest)throw Error("foul_profile_digest");
  const r=JSON.parse(receipt),p=JSON.parse(raw);
  if(r.kind!=="restricted_nba_foul_profile_receipt_v1"||r.digest!==i.digest||r.asOf!==i.asOf||r.readbackAt!==i.readbackAt||p.kind!=="restricted_nba_espn_foul_research_v1"||p.asOf!==i.asOf||p.researchOnly!==true||!Array.isArray(p.rates)||!Array.isArray(p.sources))throw Error("foul_profile_contract");
  const sources=new Map();for(const s of p.sources){if(!/^\d+$/.test(s.eventId)||!hash(s.espnDocSha256)||!hash(s.officialDocSha256)||sources.has(s.eventId))throw Error("foul_profile_source");sources.set(s.eventId,s);}
  if(starters){
   if(!Array.isArray(p.starterRoles))throw Error("starter_profile_contract");
   const rows=p.starterRoles.filter(x=>x.team===team),seen=new Set();
   if(!rows.length)throw Error("starter_profile_team_missing");
   for(const x of rows){
    if(!sources.has(x.eventId)||seen.has(x.eventId)||!(dt(x.startAt)<dt(p.asOf))||x.source!=="espn_final_explicit_starters_official_roster_reconciled"||
      !Array.isArray(x.starterIds)||x.starterIds.length!==5||new Set(x.starterIds).size!==5||x.starterIds.some(id=>typeof id!=="string"||!/^\d+$/.test(id)))throw Error("starter_profile_row");
    seen.add(x.eventId);
   }
   const retained=rows.map(x=>({...x,retainedAt:i.indexAt,digest:i.digest}));
   if(!union)return retained;
   firstHour??=h;seenPackets.add(i.digest);
   for(const x of retained){
    // Identical proof is not extra exposure. Preserve incompatible
    // alternatives for the downstream exact event/team conflict quarantine.
    const key=JSON.stringify([x.eventId,x.team,dt(x.startAt),x.starterIds.slice().sort()]);
    if(!starterRows.has(key))starterRows.set(key,x);
   }
   if(seenPackets.size>=3)break;
   continue;
  }
  const rates=p.rates.filter(x=>x.team===team),seen=new Set();if(!rates.length)throw Error("foul_profile_team_missing");
  for(const x of rates){if(!/^\d+$/.test(x.playerId)||seen.has(x.playerId)||!count(x.games)||x.games<5||x.games>20||!Number.isFinite(x.minutes)||x.minutes<=0||!Number.isFinite(x.personalFoulsPer36)||x.personalFoulsPer36<0||x.foulsDrawnPer36!==null||!Array.isArray(x.eventIds)||new Set(x.eventIds).size!==x.games||x.eventIds.length!==x.games||x.eventIds.some(id=>!sources.has(id)))throw Error("foul_profile_rate");
   const e=x.explicitFoulDraws;if(e!==undefined&&(!e||e.kind!==Draws.KIND||!count(e.games)||e.games<5||e.games>x.games||!Number.isFinite(e.minutes)||e.minutes<=0||e.minutes>x.minutes||!count(e.draws)||e.per36!==36*e.draws/e.minutes||!Array.isArray(e.eventIds)||e.eventIds.length!==e.games||new Set(e.eventIds).size!==e.games||e.eventIds.some(id=>!x.eventIds.includes(id))))throw Error("foul_profile_explicit_draw_rate");
   seen.add(x.playerId);}
  return {researchOnly:true,modelApproved:false,team,asOf:i.asOf,availableAt:i.indexAt,digest:i.digest,rates,sources:[...sources.values()],source:p.source};
 }
 return union?[...starterRows.values()]:null;
}
const readTeam=(a,team,asOf)=>readIndexedTeam(a,team,asOf,false);
const readStarterTeam=async(a,team,asOf,opts)=>(await readIndexedTeam(a,team,asOf,true,opts))??[];
module.exports={reconcile,run,readTeam,readStarterTeam,historicalStarterRoles,balanceTargets};




