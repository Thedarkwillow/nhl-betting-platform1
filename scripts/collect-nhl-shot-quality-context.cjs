"use strict";
// One free NHL play-by-play read per previously PP-verified game. Reuses the
// existing role source workflow and official box receipt; no new schedule.
const {createHash}=require("node:crypto"),S=require("../src/nhl-official-shot-quality-research.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex"),hash=x=>/^[a-f0-9]{64}$/.test(x??""),bytes=x=>Buffer.from(JSON.stringify(x)+"\n"),dt=Date.parse;
const sameInstant=(a,b)=>typeof a==="string"&&typeof b==="string"&&Number.isFinite(dt(a))&&dt(a)===dt(b);
function checkTeams(game,packet){
 if(game.teams===undefined)return;
 if(!Array.isArray(game.teams)||game.teams.length!==2||!Array.isArray(packet.teams)||packet.teams.length!==2)throw Error("shot_scope_teams");
 const expected=game.teams.map(t=>typeof t==="string"?{code:t}:t);
 if(expected.some(t=>!t||!/^[A-Z]{2,3}$/.test(t.code??""))||new Set(expected.map(t=>t.code)).size!==2||!expected.every(t=>packet.teams.some(v=>v.code===t.code&&(t.id===undefined||t.id===v.id))))throw Error("shot_scope_teams");
}
const root="morning/nhl-official-shot-quality-v1/games/",pp="morning/nhl-pp-workload-v1/games/";
async function collect(a,games,{clock=()=>new Date().toISOString(),client=fetch,store,protectedWindow,maxGames=8}={}){
 store??=require("./morning-board-identity-join.cjs").immutable;protectedWindow??=require("./challenger-pregame-snapshot.cjs").protectedWindow;
 const at=clock(),out={status:"source_attempts_completed",eligibleGames:0,readbackGames:0,rawCandidateReadbacks:0,unblockedWithCoordinates:0,missingCoordinates:0,missingBlockedShooter:0,requests:0,paidRequests:0,failures:{}};
 if(protectedWindow(dt(at)))return {...out,status:"protected_window_skip"};
 for(const g of [...new Map(games.map(g=>[g.eventId,g])).values()]){
  if(out.requests>=maxGames||protectedWindow(dt(clock())))break;
  if(!/^\d{4}02\d{4}$/.test(g.eventId)||!(dt(g.startAt)<dt(at)-4*3600000))continue;
  const k=root+g.eventId,p=pp+g.eventId;if(await a.read(k+"/receipt.json",{missingOk:true}))continue;
  try{
   const rb=await a.read(p+"/receipt.json",{missingOk:true});if(!rb)continue;const r=JSON.parse(rb);if(r.kind!=="restricted_nhl_pp_workload_receipt_v1"||!hash(r.digest)||!(dt(r.readbackAt)<=dt(at)))throw Error("shot_pp_receipt");
   const pkt=await a.read(p+"/"+r.digest+".json");if(!pkt||sha(pkt)!==r.digest)throw Error("shot_pp_digest");const d=JSON.parse(pkt);
   if(d.kind!=="restricted_nhl_pp_workload_v1"||d.gameId!==g.eventId||!sameInstant(d.startAt,g.startAt)||!(dt(g.startAt)<dt(d.observedAt)&&dt(d.observedAt)<=dt(r.readbackAt))||!hash(d.digests?.box)||!Array.isArray(d.rows)||d.rows.length!==36)throw Error("shot_pp_contract");
   const box=await a.read(p+"/box-"+d.digests.box);if(!box||sha(box)!==d.digests.box)throw Error("shot_box_digest");
   const claimDay=at.slice(0,10),claimAt=clock();out.eligibleGames++;if(!await a.putIfAbsent(k+"/attempts/"+claimDay+".json",bytes({observedAt:claimAt,ppDigest:r.digest})))continue;
   if(protectedWindow(dt(clock())))break;out.requests++;
   const response=await client("https://api-web.nhle.com/v1/gamecenter/"+g.eventId+"/play-by-play",{redirect:"error",signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error("http_"+response.status);
   const raw=Buffer.from(await response.arrayBuffer());if(!raw.length||raw.length>2000000)throw Error("shot_source_size");const pbpDigest=sha(raw),observedAt=clock();
   // Keep bounded, already-fetched source bytes even when stricter normalized
   // reconciliation rejects them. A candidate is never a verified packet;
   // the ordinary reader still requires and replays the unchanged success receipt.
   if(protectedWindow(dt(observedAt)))break;
   if(!(dt(at)<=dt(claimAt)&&dt(claimAt)<=dt(observedAt)))throw Error("shot_candidate_clock");
   await store(a,k+"/pbp-"+pbpDigest,raw);
   const candidateReadbackAt=clock();if(protectedWindow(dt(candidateReadbackAt)))break;
   if(!(dt(observedAt)<=dt(candidateReadbackAt)))throw Error("shot_candidate_clock");
   await store(a,k+"/attempts/"+claimDay+"-source.json",bytes({kind:"restricted_nhl_shot_source_candidate_v1",eventId:g.eventId,startAt:g.startAt,claimDay,ppDigest:r.digest,boxDigest:d.digests.box,pbpDigest,observedAt,readbackAt:candidateReadbackAt,verifiedShotPacket:false}));
   out.rawCandidateReadbacks++;
   const normalized=S.parse(JSON.parse(box),JSON.parse(raw),{eventId:g.eventId,startAt:g.startAt,boxDigest:d.digests.box,pbpDigest,readbackAt:observedAt});
   checkTeams(g,normalized);
   if(normalized.roster.length!==36||!normalized.roster.every(x=>d.rows.some(r=>r.playerId===String(x.id)&&normalized.teams.some(t=>t.id===x.team&&t.code===r.team))))throw Error("shot_pp_roster_mismatch");
   if(protectedWindow(dt(clock())))break;
   const normalizedBytes=bytes({...normalized,ppDigest:r.digest}),digest=sha(normalizedBytes);await store(a,k+"/"+digest+".json",normalizedBytes);
   const readbackAt=clock();if(protectedWindow(dt(readbackAt)))break;
   await store(a,k+"/receipt.json",bytes({kind:"nhl_official_shot_quality_receipt_v1",digest,readbackAt,ppDigest:r.digest}));
   out.readbackGames++;out.unblockedWithCoordinates+=normalized.shots.length;out.missingCoordinates+=normalized.missingCoordinates;out.missingBlockedShooter+=normalized.missingBlockedShooter;
  }catch(e){const c=/^[a-z_0-9]+$/.test(e.message)?e.message:"shot_source_failed";out.failures[c]=(out.failures[c]??0)+1;if(["http_401","http_403","http_429"].includes(c))break;}
 }
 return out;
}
// Derive a research view only after exact legacy packet replay. The PBP
// goalie ID alone does not prove the opposing goalie actually played.
function goalieView(game,box){
 const counts={},byId=new Map(),skaters=new Set(game.roster.map(x=>x.id));
 for(const side of ["home","away"]){
  const rows=box.playerByGameStats?.[side+"Team"]?.goalies;
  if(!Array.isArray(rows))continue;
  for(const row of rows){const id=row?.playerId;if(!Number.isSafeInteger(id)||id<=0)continue;const a=byId.get(id)??[];a.push({team:box[side+"Team"].id,toi:row.toi});byId.set(id,a);}
 }
 const shots=game.shots.map(s=>{
  const matches=byId.get(s.goalieId)??[],r=matches[0];
  const m=typeof r?.toi==="string"&&/^(\d{1,3}):([0-5]\d)$/.exec(r.toi);
  const reason=s.goalieId===null?"missing_pbp_goalie":skaters.has(s.goalieId)?"goalie_box_skater_conflict":!matches.length?"goalie_box_unmatched":matches.length!==1?"goalie_box_ambiguous":r.team===s.teamId?"goalie_box_team_conflict":!m||Number(m[1])*60+Number(m[2])<=0?"goalie_box_playing_time_unverified":"verified";
  counts[reason]=(counts[reason]??0)+1;
  return reason==="verified"?s:{...s,goalieId:null};
 });
 return {...game,shots,goalieProof:{revision:"opponent_box_positive_toi_v1",counts}};
}
async function read(a,games,asOf){
 const out=[];for(const game of games){const k=root+game.eventId,p=pp+game.eventId,rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb)continue;const r=JSON.parse(rb);
  if(r.kind!=="nhl_official_shot_quality_receipt_v1"||!hash(r.digest)||!hash(r.ppDigest)||!Number.isFinite(dt(r.readbackAt)))throw Error("shot_archive_receipt");if(!(dt(r.readbackAt)<=dt(asOf)))continue;
  const raw=await a.read(k+"/"+r.digest+".json");if(!raw||sha(raw)!==r.digest)throw Error("shot_packet_digest");const n=JSON.parse(raw);
  if(n.eventId!==game.eventId)throw Error("shot_packet_game");
  if(!sameInstant(n.startAt,game.startAt))throw Error("shot_packet_start_instant");
  if(n.ppDigest!==r.ppDigest)throw Error("shot_packet_pp_binding");
  if(!hash(n.boxDigest)||!hash(n.pbpDigest))throw Error("shot_packet_source_digest");
  if(!(dt(n.startAt)<dt(n.readbackAt)&&dt(n.readbackAt)<=dt(r.readbackAt)))throw Error("shot_packet_clock");
  const ppReceipt=await a.read(p+"/receipt.json",{missingOk:true});if(!ppReceipt)throw Error("shot_pp_readback_missing");
  const pr=JSON.parse(ppReceipt);if(pr.kind!=="restricted_nhl_pp_workload_receipt_v1"||pr.digest!==r.ppDigest||!(dt(pr.readbackAt)<=dt(n.readbackAt)))throw Error("shot_pp_readback_receipt");
  const pkt=await a.read(p+"/"+pr.digest+".json");if(!pkt||sha(pkt)!==pr.digest)throw Error("shot_pp_readback_digest");
  const pd=JSON.parse(pkt);
  if(pd.kind!=="restricted_nhl_pp_workload_v1"||pd.gameId!==game.eventId)throw Error("shot_pp_readback_game");
  if(!sameInstant(pd.startAt,game.startAt))throw Error("shot_pp_readback_start_instant");
  if(pd.digests?.box!==n.boxDigest)throw Error("shot_pp_readback_box_binding");
  if(!(dt(pd.startAt)<dt(pd.observedAt)&&dt(pd.observedAt)<=dt(pr.readbackAt)))throw Error("shot_pp_readback_clock");
  if(!Array.isArray(pd.rows)||pd.rows.length!==36)throw Error("shot_pp_readback_roster_size");
  const box=await a.read(p+"/box-"+n.boxDigest),pbp=await a.read(k+"/pbp-"+n.pbpDigest);if(!box||!pbp||sha(box)!==n.boxDigest||sha(pbp)!==n.pbpDigest)throw Error("shot_source_readback");
  const fresh=S.parse(JSON.parse(box),JSON.parse(pbp),{eventId:game.eventId,startAt:n.startAt,boxDigest:n.boxDigest,pbpDigest:n.pbpDigest,readbackAt:n.readbackAt});
  checkTeams(game,fresh);
  if(JSON.stringify({...fresh,ppDigest:r.ppDigest})!==JSON.stringify(n))throw Error("shot_normalized_readback");if(fresh.roster.length!==36||!fresh.roster.every(x=>pd.rows.some(v=>v.playerId===String(x.id)&&fresh.teams.some(t=>t.id===x.team&&t.code===v.team))))throw Error("shot_pp_readback_roster");out.push({...goalieView(fresh,JSON.parse(box)),ppDigest:r.ppDigest,readbackAt:r.readbackAt});
 }return out;
}
// Replay a bounded already-captured source for diagnosis only. Even a
// successful parser replay is NOT a normalized immutable success receipt.
async function inspectCandidate(a,game,day,asOf){
 if(typeof game?.eventId!=="string"||!/^\d{4}02\d{4}$/.test(game.eventId)||!Number.isFinite(dt(game.startAt))||typeof day!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(dt(asOf)))throw Error("shot_candidate_scope");
 const k=root+game.eventId,p=pp+game.eventId,ck=k+"/attempts/"+day;
 const rb=await a.read(ck+"-source.json",{missingOk:true});
 if(!rb){
  // Missing candidate bytes do not explain whether upstream PP evidence
  // was available or whether this UTC day's source attempt was claimed.
  // Inspect only two existing markers, never promote either to a receipt,
  // never infer a source request occurred or repeat one.
  const [claim,pr]=await Promise.all([a.read(ck+".json",{missingOk:true}),a.read(p+"/receipt.json",{missingOk:true})]);
  if(!pr){
   if(claim)throw Error("shot_candidate_missing_claim_binding");
   return {status:"candidate_missing_pp_receipt_marker"};
  }
  const q=JSON.parse(pr),readback=dt(q?.readbackAt),dayStart=dt(day+"T00:00:00Z"),cutoff=Math.min(dt(asOf),dayStart+86400000);
  if(q?.kind!=="restricted_nhl_pp_workload_receipt_v1"||typeof q.digest!=="string"||!hash(q.digest)||!(dt(game.startAt)<readback))throw Error("shot_candidate_missing_pp_marker");
  if(claim){
   const c=JSON.parse(claim),observed=dt(c?.observedAt);
   if(c?.ppDigest!==q.digest||!(readback<=observed&&dayStart<=observed&&observed<dayStart+86400000))throw Error("shot_candidate_missing_claim_binding");
   if(observed>dt(asOf))return {status:"candidate_missing_claim_not_yet_available"};
   return {status:"candidate_missing_claim_no_source"};
  }
  if(readback>cutoff||readback===dayStart+86400000)return {status:"candidate_missing_pp_not_available_on_probe_day"};
  return {status:"candidate_missing_no_shot_claim"};
 }
 const r=JSON.parse(rb);
 if(r.kind!=="restricted_nhl_shot_source_candidate_v1"||r.verifiedShotPacket!==false||r.eventId!==game.eventId||!sameInstant(r.startAt,game.startAt)||r.claimDay!==day||![r.ppDigest,r.boxDigest,r.pbpDigest].every(x=>typeof x==="string"&&hash(x))||!(dt(r.startAt)<dt(r.observedAt)&&dt(r.observedAt)<=dt(r.readbackAt)))throw Error("shot_candidate_contract");
 if(dt(r.readbackAt)>dt(asOf))return {status:"not_yet_available"};
 const claim=await a.read(ck+".json",{missingOk:true}),pr=await a.read(p+"/receipt.json",{missingOk:true});
 if(!claim||!pr)throw Error("shot_candidate_claim_missing");
 const c=JSON.parse(claim),q=JSON.parse(pr);
 if(c.ppDigest!==r.ppDigest||!(dt(r.startAt)<dt(c.observedAt)&&dt(c.observedAt)<=dt(r.observedAt))||q.kind!=="restricted_nhl_pp_workload_receipt_v1"||q.digest!==r.ppDigest||!(dt(q.readbackAt)<=dt(c.observedAt)))throw Error("shot_candidate_claim_binding");
 const pd=await a.read(p+"/"+r.ppDigest+".json",{missingOk:true});
 if(!pd||sha(pd)!==r.ppDigest)throw Error("shot_candidate_pp_digest");
 const d=JSON.parse(pd);
 if(d.kind!=="restricted_nhl_pp_workload_v1"||d.gameId!==game.eventId||!sameInstant(d.startAt,game.startAt)||d.digests?.box!==r.boxDigest||!Array.isArray(d.rows)||d.rows.length!==36||!(dt(d.startAt)<dt(d.observedAt)&&dt(d.observedAt)<=dt(q.readbackAt)))throw Error("shot_candidate_pp_contract");
 const box=await a.read(p+"/box-"+r.boxDigest,{missingOk:true}),pbp=await a.read(k+"/pbp-"+r.pbpDigest,{missingOk:true});
 if(!box||!pbp||!pbp.length||pbp.length>2000000||sha(box)!==r.boxDigest||sha(pbp)!==r.pbpDigest)throw Error("shot_candidate_source_digest");
 try{
  const n=S.parse(JSON.parse(box),JSON.parse(pbp),{eventId:game.eventId,startAt:game.startAt,boxDigest:r.boxDigest,pbpDigest:r.pbpDigest,readbackAt:r.observedAt});
  checkTeams(game,n);
  if(n.roster.length!==36||!n.roster.every(x=>d.rows.some(v=>v.playerId===String(x.id)&&n.teams.some(t=>t.id===x.team&&t.code===v.team))))throw Error("shot_pp_roster_mismatch");
  return {status:"parser_passed_no_receipt"};
 }catch(e){return {status:"parser_rejected",reason:/^[a-z_0-9]{1,120}$/.test(e?.message??"")?e.message:"shot_source_failed"};}
}
module.exports={collect,read,inspectCandidate,goalieView};
