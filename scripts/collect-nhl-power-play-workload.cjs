"use strict";
const {createHash}=require("node:crypto"),P=require("../src/nhl-power-play-evidence.cjs"),Schedule=require("./nhl-pp-final-schedule.cjs"),dt=Date.parse,H=3600000;
const sha=b=>createHash("sha256").update(b).digest("hex"),bytes=o=>Buffer.from(JSON.stringify(o)+"\n"),hash=x=>/^[a-f0-9]{64}$/.test(x??""),now=()=>new Date().toISOString();
const root="morning/nhl-pp-workload-v1/";
const gameKey=id=>root+"games/"+id;
const sameClock=(a,b)=>typeof a==="string"&&typeof b==="string"&&Number.isFinite(dt(a))&&dt(a)===dt(b);
const sameIdentity=(a,b)=>!!a&&!!b&&sameClock(a.startAt,b.startAt)&&a.teams.join("|")===b.teams.join("|");
function eligible(rp,events,at,{lookaheadHours=6,identityEvidence=null}={}){
 if(![6,24].includes(lookaheadHours))throw Error("nhl_profile_lookahead");
 if(!hash(rp?.packetSha256)||!(dt(rp.readbackAt)<=dt(at)))return [];
 const club=new Set(events.filter(e=>e.sport==="NHL"&&dt(e.observedAt)<=dt(at)&&dt(e.startAt)>dt(at)+900000&&dt(e.startAt)<=dt(at)+lookaheadHours*H).flatMap(e=>e.teams.map(t=>t.code)));
 if(!club.size)return [];
 const m=new Map();
 for(const r of rp.rows??[]){
  if(!/^\d{4}02\d{4}$/.test(r.eventId)||!(dt(r.startAt)<dt(at)-4*H&&dt(r.startAt)>dt(at)-45*24*H))continue;
  const teams=[r.team,r.opponent].sort();
  if(!teams.every(t=>/^[A-Z]{2,3}$/.test(t??""))||teams[0]===teams[1])continue;
  const v={eventId:r.eventId,startAt:r.startAt,teams,roster:[]};
  if(m.has(r.eventId)&&!sameIdentity(m.get(r.eventId),v)){m.set(r.eventId,null);continue;}
  const g=m.get(r.eventId)??v;
  g.roster.push({playerId:r.playerId,team:r.team,minutes:r.minutes});m.set(r.eventId,g);
 }
 if(identityEvidence)for(const [id,g] of m)identityEvidence.set(id,g);
 return [...m.values()].filter(g=>g&&g.teams.some(t=>club.has(t))&&g.roster.length===36&&new Set(g.roster.map(r=>r.playerId)).size===36&&g.teams.every(t=>g.roster.filter(r=>r.team===t).length===18)).sort((a,b)=>dt(b.startAt)-dt(a.startAt));
}
// Both sources must preserve conflict markers before upcoming-club filtering.
// Partial role history supplies identity only, never a complete skater proof.
async function candidateScope(a,rp,events,at,{lookaheadHours=6}={}){
 const role=new Map(),schedule=new Map(),opts={lookaheadHours},primary=eligible(rp,events,at,{...opts,identityEvidence:role});
 const fallback=await Schedule.read(a,events,at,{...opts,identityEvidence:schedule}),heldIds=new Set();
 for(const [id,g] of role)if(!g||schedule.has(id)&&!sameIdentity(g,schedule.get(id)))heldIds.add(id);
 for(const [id,g] of schedule)if(!g)heldIds.add(id);
 const m=new Map();for(const x of fallback)if(!heldIds.has(x.eventId))m.set(x.eventId,x);
 for(const g of primary){
  if(heldIds.has(g.eventId))continue;
  const v=m.get(g.eventId);
  // Keep the independent schedule proof with an exact richer position packet.
  m.set(g.eventId,v?{...v,...g}:g);
 }
 return {games:[...m.values()].sort((a,b)=>dt(b.startAt)-dt(a.startAt)),heldIds,identityConflictIds:heldIds.size};
}
const rosterReconciles=(g,parsed)=>g.roster.length===36?parsed.every(p=>g.roster.some(r=>r.playerId===p.playerId&&r.team===p.team&&Math.abs(r.minutes-p.totalSeconds/60)<=1/30)):g.roster.length===0&&hash(g.scheduleDigest)&&parsed.length===36;
function urls(id){if(!/^\d{4}02\d{4}$/.test(id))throw Error("nhl_pp_game_id");const y=Number(id.slice(0,4));return {event:"https://www.nhl.com/scores/htmlreports/"+y+(y+1)+"/ES"+id.slice(4)+".HTM",box:"https://api-web.nhle.com/v1/gamecenter/"+id+"/boxscore",landing:"https://api-web.nhle.com/v1/gamecenter/"+id+"/landing"};}
// The independently reconciled special-teams collector may already have
// archived the exact same Event Summary/box/landing bytes after TOI HTTP400.
// Rehash and reparse all three sources plus the 36 verified reconstructed
// skaters before reusing them. A bad retained fallback never prompts a replay.
class RetainedGameHold extends Error {}
const retainedHold=(code,detail,proofDetail)=>{const e=new RetainedGameHold(code);if(detail!==undefined)e.failureDetail=detail;if(proofDetail!==undefined)e.proofDetail=proofDetail;throw e;};
function retainedJson(b,code){try{return JSON.parse(b);}catch{retainedHold(code);}}
async function retainedSpecialTeams(a,g,at){
 const base="morning/nhl-special-teams/v1",b=await a.read(base+"/"+g.eventId+".json",{missingOk:true});if(!b)return null;
 const d=retainedJson(b,"special_teams_archive_json");if(!d||typeof d!=="object")retainedHold("special_teams_archive_contract");const proof=d.officialTotalsEvidence;
 if(d.officialTotalsSource!=="nhl_verified_event_summary")return null;
 const r=d.reconciliation;
 if(d.kind!=="nhl_special_teams_game_v1"||d.gameId!==g.eventId||!(dt(g.startAt)<dt(d.observedAt)&&dt(d.observedAt)<=dt(at))||
   proof?.source!=="official_event_summary_box_landing"||!Array.isArray(d.issues)||d.issues.length||
   r?.players!==36||r.matched!==36||r.within2s!==36||r.missingOfficial!==0||r.badOfficial!==0||r.unknownPosition!==0||
   (!Array.isArray(d.players)||d.players.some(p=>!p||typeof p!=="object")))retainedHold("special_teams_archive_contract");
 const raw={},digests={};
 for(const name of Object.keys(urls(g.eventId))){
  const digest=proof.digests?.[name];if(!hash(digest))retainedHold("special_teams_source_digest");
  const v=await a.read(base+"/official-totals/"+g.eventId+"/"+name+"-"+digest,{missingOk:true});
  if(!v||!v.length||v.length>2e6||sha(v)!==digest)retainedHold("special_teams_source_readback");
  raw[name]=v;digests[name]=digest;
 }
 const box=retainedJson(raw.box,"special_teams_source_json"),landing=retainedJson(raw.landing,"special_teams_source_json");
 let parsed;try{parsed=P.parse(raw.event.toString("utf8"),box,landing,g);}catch(e){retainedHold(/^nhl_pp_[a-z0-9_]+$/.test(e?.message??"")?e.message:"special_teams_source_reparse",e?.failureDetail,e?.proofDetail);}
 const skaters=d.players.filter(p=>p.pos!=="G"),byId=new Map(skaters.map(p=>[String(p.playerId),p]));
 if(parsed.length!==36||skaters.length!==36||byId.size!==36||parsed.some(p=>{
  const q=byId.get(p.playerId);return !q||q.pos!==p.position||
    ![[q.total,p.totalSeconds],[q.pp,p.ppSeconds],[q.pk,p.shSeconds],[q.ev,p.evSeconds]].every(([x,y])=>Number.isSafeInteger(x)&&Math.abs(x-y)<=1);
 }))retainedHold("special_teams_workload_reconcile");
 return {raw,digests,parsed,sourceEvidence:{kind:"retained_verified_special_teams_summary_v1",archiveDigest:sha(b),observedAt:d.observedAt}};
}
// Retain the unmodified three authorized final sources before parsing. A
// rejected raw triple is not a workload receipt and can never supply a row.
// Reuse exact bytes on later eligible attempts, and also recognize the
// existing historical collector's immutable direct-source receipt.
const rawSourceReceipt=k=>k+"/raw-sources-v1/receipt.json";
async function rawSource(a,g,at){
 const k=gameKey(g.eventId),historical="morning/nhl-power-play-history/v1/sources/"+g.eventId;
 for(const [locator,base,kind,local] of [[rawSourceReceipt(k),k,"nhl_pp_workload_raw_source_v1",true],[historical+"/receipt.json",historical,"nhl_pp_history_raw_receipt_v1",false]]){
  const b=await a.read(locator,{missingOk:true});if(!b)continue;
  let d;try{d=JSON.parse(b);}catch{retainedHold("nhl_pp_raw_source_receipt");}
  const teams=local?d?.teams:d?.clubs;
  if(d?.kind!==kind||d.gameId!==g.eventId||!sameClock(d.startAt,g.startAt)||!Array.isArray(teams)||teams.join("|")!==g.teams.join("|")||
    !(dt(g.startAt)<dt(d.observedAt)&&dt(d.observedAt)<=dt(at)))retainedHold("nhl_pp_raw_source_receipt");
  const raw={},digests={};
  for(const name of Object.keys(urls(g.eventId))){
   const digest=d.digests?.[name];if(!hash(digest))retainedHold("nhl_pp_raw_source_digest");
   const v=await a.read(base+"/"+name+"-"+digest,{missingOk:true});
   if(!v||!v.length||v.length>2e6||sha(v)!==digest)retainedHold("nhl_pp_raw_source_readback");
   raw[name]=v;digests[name]=digest;
  }
  return {raw,digests,rawLocal:local,rawEvidence:{kind,receiptDigest:sha(b),observedAt:d.observedAt}};
 }
 return null;
}
async function retainRawSource(a,k,g,raw,digests,{clock,store,protectedWindow}){
 for(const [name,b] of Object.entries(raw)){
  if(protectedWindow(dt(clock())))return null;
  await store(a,k+"/"+name+"-"+digests[name],b);
 }
 const observedAt=clock();if(protectedWindow(dt(observedAt)))return null;
 if(!(dt(g.startAt)<dt(observedAt)))throw Error("nhl_pp_raw_source_clock");
 const receipt=bytes({kind:"nhl_pp_workload_raw_source_v1",gameId:g.eventId,startAt:g.startAt,teams:g.teams,observedAt,digests});
 await store(a,rawSourceReceipt(k),receipt);
 // Independently verify the immutable locator and all three source bytes.
 const saved=await rawSource(a,g,clock());
 if(!saved||!saved.rawLocal||saved.rawEvidence.receiptDigest!==sha(receipt))throw Error("nhl_pp_raw_source_readback");
 return saved;
}
// Shared immutable receipt writer: exactly the same contract for a live
// collection or an already verified retained special-teams reconstruction.
async function archiveVerified(a,k,g,rp,{raw,digests,parsed,retained,rawLocal=false,rawEvidence=null},{clock,store,protectedWindow}){
 if(!rosterReconciles(g,parsed))throw Error("position_roster_mismatch");
 if(protectedWindow(dt(clock())))return false;
 if(!rawLocal)for(const [name,b] of Object.entries(raw))await store(a,k+"/"+name+"-"+digests[name],b);
 const observedAt=clock(),d=bytes({kind:"restricted_nhl_pp_workload_v1",gameId:g.eventId,startAt:g.startAt,teams:g.teams,observedAt,positionDigest:g.roster.length===36?rp.packetSha256:null,scheduleDigest:g.scheduleDigest??null,digests,rows:parsed,...(retained?{sourceEvidence:retained.sourceEvidence}:rawEvidence?{sourceEvidence:rawEvidence}:{})});
 const digest=sha(d);await store(a,k+"/"+digest+".json",d);
 const readbackAt=clock();if(protectedWindow(dt(readbackAt)))return false;
 await store(a,k+"/receipt.json",bytes({kind:"restricted_nhl_pp_workload_receipt_v1",digest,readbackAt}));
 return true;
}
async function collect(a,rp,events,{clock=now,client=fetch,store=null,protectedWindow=null,maxGames=8}={}){
 store??=require("./morning-board-identity-join.cjs").immutable;protectedWindow??=require("./challenger-pregame-snapshot.cjs").protectedWindow;
 const at=clock(),out={status:"source_attempts_completed",eligibleGames:0,readbackGames:0,rows:0,positivePp:0,zeroPp:0,requests:0,paidRequests:0,reusedSpecialTeams:0,reusedRawSources:0,rawSourceReadbacks:0,historicalAttemptHeld:0,inspectedCandidates:0,skippedExistingReceiptMarker:0,skippedExistingDailyClaim:0,claimConflicts:0,newClaims:0,failures:{},failureDetails:{},failureProofDetails:{}};
 if(protectedWindow(dt(at)))return {...out,status:"protected_window_skip"};
 const roleEvidence=new Map(),primary=eligible(rp,events,at,{identityEvidence:roleEvidence});
 if(!primary.length&&![...roleEvidence.values()].includes(null)){const schedule=await Schedule.collect(a,at,{clock,client,store,protectedWindow});out.scheduleRequests=schedule.requests;out.requests+=schedule.requests;out.scheduleFailures=schedule.failures;}
 const {games,identityConflictIds}=await candidateScope(a,rp,events,clock());out.identityConflictIds=identityConflictIds;out.eligibleGames=games.length;out.scheduleDiscovered=games.filter(g=>g.scheduleDigest).length;
 let attempted=0;
 out.historicalPreflightProbes=0;
 // Preserve ordinary newest-first priority. Only after finding a known
 // historical hold rotate the unvisited tail hourly (never the newest batch),
 // so a bounded prefix of historical holds cannot indefinitely starve it.
 const ordered=[...games];let rotated=false;
 const rotateAfterHold=i=>{
  if(rotated)return;rotated=true;
  const from=Math.max(i+1,maxGames),tail=ordered.slice(from);
  if(tail.length){const offset=Math.floor(dt(at)/H)*maxGames%tail.length;ordered.splice(from,tail.length,...tail.slice(offset),...tail.slice(0,offset));}
 };
 for(let i=0;i<ordered.length;i++){
  const g=ordered[i];
  if(attempted>=maxGames||out.historicalPreflightProbes>=3*maxGames||protectedWindow(dt(clock())))break;
  out.inspectedCandidates++;
  const k=gameKey(g.eventId);
  // Presence alone is a skip marker, not a verified receipt or usable row.
  if(await a.read(k+"/receipt.json",{missingOk:true})){out.skippedExistingReceiptMarker++;continue;}
  // At most one claimed attempt per game UTC date. Existing claims remain
  // immutable; a known historical hold is not a local source attempt.
  const claim=k+"/attempts/"+at.slice(0,10)+".json",historicalClaim="morning/nhl-power-play-history/v1/attempts/"+g.eventId+"/"+at.slice(0,10)+".json";
  if(await a.read(claim,{missingOk:true})){out.skippedExistingDailyClaim++;continue;}
  out.historicalPreflightProbes++;
  try{
   let retained,prior;
   if(await a.read(historicalClaim,{missingOk:true})){
    retained=await retainedSpecialTeams(a,g,clock());
    prior=retained?null:await rawSource(a,g,clock());
    if(!retained&&!prior){out.historicalAttemptHeld++;rotateAfterHold(i);continue;}
   }
   const claimAt=clock();if(protectedWindow(dt(claimAt))||claimAt.slice(0,10)!==at.slice(0,10))break;
   if(!await a.putIfAbsent(claim,bytes({observedAt:claimAt,positionDigest:g.roster.length===36?rp.packetSha256:null,scheduleDigest:g.scheduleDigest??null}))){out.claimConflicts++;continue;}
   attempted++;out.newClaims++;
   retained??=await retainedSpecialTeams(a,g,clock());
   prior=retained?null:prior??await rawSource(a,g,clock());
   const sourceUrls=urls(g.eventId);
   if(prior)out.reusedRawSources++;
   // Recheck after claiming in case the historical source was dispatched
   // between the preflight and claim. Never repeat a held source request.
   if(!retained&&!prior&&await a.read(historicalClaim,{missingOk:true})){out.historicalAttemptHeld++;rotateAfterHold(i);continue;}
   const raw=retained?.raw??prior?.raw??{},digests=retained?.digests??prior?.digests??{};
   if(!retained&&!prior)for(const [name,url] of Object.entries(sourceUrls)){
    if(protectedWindow(dt(clock())))throw Error("protected_window");
    out.requests++;const r=await client(url,{redirect:"error",signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error("http_"+r.status);
    const b=Buffer.from(await r.arrayBuffer());if(!b.length||b.length>2e6)throw Error("source_size");raw[name]=b;digests[name]=sha(b);
   }
   if(!retained&&!prior){prior=await retainRawSource(a,k,g,raw,digests,{clock,store,protectedWindow});if(!prior)break;out.rawSourceReadbacks++;}
   const parsed=retained?.parsed??P.parse(raw.event.toString("utf8"),JSON.parse(raw.box),JSON.parse(raw.landing),g);
   if(!await archiveVerified(a,k,g,rp,{raw,digests,parsed,retained,rawLocal:prior?.rawLocal,rawEvidence:prior?.rawEvidence},{clock,store,protectedWindow}))break;
   out.readbackGames++;if(retained)out.reusedSpecialTeams++;out.rows+=parsed.length;out.positivePp+=parsed.filter(r=>r.ppSeconds>0).length;out.zeroPp+=parsed.filter(r=>r.ppSeconds===0).length;
  }catch(e){const code=/^[a-z_0-9]+$/.test(e.message)?e.message:"source_failed";out.failures[code]=(out.failures[code]??0)+1;P.countFailureDetail(out.failureDetails,e,out.failureProofDetails);if(["http_401","http_403","http_429"].includes(code))break;}
 }
 return out;
}
// Prepare tomorrow's existing archival facts without a source client. Only
// inspect upcoming archive-only scope, rotate bounded prior-final candidates,
// and never consume the ordinary per-game claim until retained evidence has
// been fully rehashed/reparsed and the roster reconciles. Missing/invalid
// evidence cannot become a receipt or force a live repeat.
async function prewarmRetained(a,rp,events,{clock=now,store=null,protectedWindow=null}={}){
 store??=require("./morning-board-identity-join.cjs").immutable;protectedWindow??=require("./challenger-pregame-snapshot.cjs").protectedWindow;
 const at=clock(),t=dt(at),out={status:"archive_only_pp_workload_reuse",eligibleGames:0,probed:0,alreadyArchived:0,alreadyClaimed:0,noRetainedEvidence:0,invalidRetainedEvidence:0,invalidRetainedReasons:{},invalidRetainedDetails:{},invalidRetainedProofDetails:{},readbackGames:0,reusedSpecialTeams:0,reusedRawSources:0,rows:0,positivePp:0,zeroPp:0,requests:0,paidRequests:0};
 if(protectedWindow(t))return {...out,status:"protected_window_skip"};
 const future=events.filter(e=>e.sport==="NHL"&&dt(e.observedAt)<=t&&dt(e.startAt)>t+6*H&&dt(e.startAt)<=t+24*H);
 if(!future.length)return out;
 const {games,identityConflictIds}=await candidateScope(a,rp,future,at,{lookaheadHours:24});out.identityConflictIds=identityConflictIds;out.eligibleGames=games.length;
 if(!games.length)return out;
 const offset=Math.floor(t/H)*24%games.length,limit=Math.min(24,games.length);
 for(let i=0;i<limit;i++){
  if(out.readbackGames>=8||protectedWindow(dt(clock())))break;
  const g=games[(offset+i)%games.length],k=gameKey(g.eventId),claim=k+"/attempts/"+at.slice(0,10)+".json";out.probed++;
  if(await a.read(k+"/receipt.json",{missingOk:true})){out.alreadyArchived++;continue;}
  if(await a.read(claim,{missingOk:true})){out.alreadyClaimed++;continue;}
  let retained,prior,parsed;
  try{
   retained=await retainedSpecialTeams(a,g,clock());
   if(retained)parsed=retained.parsed;
   else{
    prior=await rawSource(a,g,clock());
    if(prior){
     const box=retainedJson(prior.raw.box,"nhl_pp_raw_source_json"),landing=retainedJson(prior.raw.landing,"nhl_pp_raw_source_json");
     try{parsed=P.parse(prior.raw.event.toString("utf8"),box,landing,g);}
     catch(e){retainedHold(/^nhl_pp_[a-z0-9_]+$/.test(e?.message??"")?e.message:"nhl_pp_raw_source_reparse",e?.failureDetail,e?.proofDetail);}
    }
   }
   if(parsed&&!rosterReconciles(g,parsed))retainedHold("position_roster_mismatch");
  }
  catch(e){
   // Pure retained-evidence validation errors may hold this game. Unknown
   // storage/access failures must hold the attempt; no provider call exists.
   if(e instanceof RetainedGameHold){
    out.invalidRetainedEvidence++;
    // All reasons are fixed local validation codes. Parser subreasons use
    // the same explicit counts-only allowlist as ordinary PP collection.
    const reason=/^(?:nhl_pp_|special_teams_)[a-z_0-9]+$/.test(e.message)||e.message==="position_roster_mismatch"?e.message:"retained_game_invalid";
    out.invalidRetainedReasons[reason]=(out.invalidRetainedReasons[reason]??0)+1;
    P.countFailureDetail(out.invalidRetainedDetails,e,out.invalidRetainedProofDetails);
    continue;
   }
   throw e;
  }
  if(!retained&&!prior){out.noRetainedEvidence++;continue;}
  const claimAt=clock();if(protectedWindow(dt(claimAt))||claimAt.slice(0,10)!==at.slice(0,10))break;
  if(!await a.putIfAbsent(claim,bytes({observedAt:claimAt,positionDigest:g.roster.length===36?rp.packetSha256:null,scheduleDigest:g.scheduleDigest??null}))){out.alreadyClaimed++;continue;}
  const evidence=retained?{...retained,retained}:{raw:prior.raw,digests:prior.digests,parsed,rawLocal:prior.rawLocal,rawEvidence:prior.rawEvidence};
  if(!await archiveVerified(a,k,g,rp,evidence,{clock,store,protectedWindow}))break;
  out.readbackGames++;if(retained)out.reusedSpecialTeams++;else out.reusedRawSources++;
  out.rows+=parsed.length;out.positivePp+=parsed.filter(r=>r.ppSeconds>0).length;out.zeroPp+=parsed.filter(r=>r.ppSeconds===0).length;
 }
 return out;
}
// Each game has its own immutable receipt and all three source digests.
// Direct verification remains strict. The live research caller may isolate
// only verified per-game validation failures; unknown storage failures still
// abort the attempt. Never add a row or zero usage for a held game.
class GameReadbackHold extends Error {}
const hold=code=>{throw new GameReadbackHold(code);};
function archivedJson(b,code){try{return JSON.parse(b);}catch{hold(code);}}
async function read(a,rp,events,at,{isolateInvalidGames=false,diagnostics=null}={}){
 const {games,identityConflictIds}=await candidateScope(a,rp,events,at),out=[];
 const counts={nhlPpIdentityConflictIds:identityConflictIds,nhlPpEligibleGames:games.length,nhlPpVerifiedGames:0,nhlPpVerifiedRows:0,nhlPpReceiptMissing:0,nhlPpReceiptInvalidOrLate:0,nhlPpInvalidGames:0,nhlPpGlobalReadHeld:0};
 for(let i=0;i<games.length;i+=8){
  const part=await Promise.all(games.slice(i,i+8).map(async g=>{
   try{
    const k=gameKey(g.eventId),rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb){counts.nhlPpReceiptMissing++;return [];}
    const r=archivedJson(rb,"nhl_pp_receipt_json");
    if(!r||r.kind!=="restricted_nhl_pp_workload_receipt_v1"||!hash(r.digest)||!(dt(r.readbackAt)<=dt(at))){counts.nhlPpReceiptInvalidOrLate++;return [];}
    const b=await a.read(k+"/"+r.digest+".json",{missingOk:true});if(!b||sha(b)!==r.digest)hold("nhl_pp_archive_digest");
    const p=archivedJson(b,"nhl_pp_archive_json");
    if(!p||p.kind!=="restricted_nhl_pp_workload_v1"||p.gameId!==g.eventId||!sameClock(p.startAt,g.startAt)||!Array.isArray(p.teams)||p.teams.join("|")!==g.teams.join("|")||!(hash(p.positionDigest)||hash(p.scheduleDigest)&&p.scheduleDigest===g.scheduleDigest)||!(dt(g.startAt)<dt(p.observedAt)&&dt(p.observedAt)<=dt(r.readbackAt)))hold("nhl_pp_archive_contract");
    const raw={};
    for(const name of Object.keys(urls(g.eventId))){const digest=p.digests?.[name];if(!hash(digest))hold("nhl_pp_source_digest");const b=await a.read(k+"/"+name+"-"+digest,{missingOk:true});if(!b||sha(b)!==digest)hold("nhl_pp_source_readback");raw[name]=b;}
    // Replay the exact archived clock spelling after verifying the same instant.
    const box=archivedJson(raw.box,"nhl_pp_source_json"),landing=archivedJson(raw.landing,"nhl_pp_source_json");
    let fresh;try{fresh=P.parse(raw.event.toString("utf8"),box,landing,{...g,startAt:p.startAt});}catch(e){
     // No raw error details enter the counts. Preserve the strict diagnostic
     // error in direct reads; a retained source that fails reparse stays held.
     if(!isolateInvalidGames)throw e;
     hold("nhl_pp_source_reparse");
    }
    if(JSON.stringify(fresh)!==JSON.stringify(p.rows)||!rosterReconciles(g,fresh))hold("nhl_pp_readback_mismatch");
    const rows=fresh.map(p=>({sport:"NHL",market:"powerPlayPoints",eventId:p.eventId,playerId:p.playerId,team:p.team,opponent:p.opponent,startAt:p.startAt,availableAt:r.readbackAt,officialFinal:true,value:p.powerPlayPoints,positionV2:p.position==="D"?"D":"F",workload:{unit:"power_play_minutes",value:p.ppSeconds/60},ppEvidenceDigest:r.digest}));
    counts.nhlPpVerifiedGames++;counts.nhlPpVerifiedRows+=rows.length;
    return rows;
   }catch(e){
    if(!isolateInvalidGames||!(e instanceof GameReadbackHold))throw e;
    counts.nhlPpInvalidGames++;
    const reason=({nhl_pp_receipt_json:"nhlPpInvalidReceiptJson",nhl_pp_archive_digest:"nhlPpInvalidArchiveDigest",nhl_pp_archive_json:"nhlPpInvalidArchiveJson",nhl_pp_archive_contract:"nhlPpInvalidArchiveContract",nhl_pp_source_digest:"nhlPpInvalidSourceDigest",nhl_pp_source_readback:"nhlPpInvalidSourceBytes",nhl_pp_source_json:"nhlPpInvalidSourceJson",nhl_pp_source_reparse:"nhlPpInvalidSourceReparse",nhl_pp_readback_mismatch:"nhlPpInvalidRosterReadback"})[e.message]??"nhlPpInvalidGameOther";
    counts[reason]=(counts[reason]??0)+1;return [];
   }
  }));out.push(...part.flat());
 }
 if(diagnostics)Object.assign(diagnostics,counts);
 return out;
}
module.exports={collect,read,eligible,candidateScope,urls,prewarmRetained};


