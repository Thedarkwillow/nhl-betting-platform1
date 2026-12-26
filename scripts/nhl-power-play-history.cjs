"use strict";
// Per-player power-play seconds of finished NHL games, for V5 only. The shift charts behind the special-teams archive are
// no longer published for most games of this season, so this reads the league's own Event Summary, box score and landing
// page instead (free, no key) and keeps a game only when all three agree (src/nhl-power-play-evidence.cjs).
// Nothing is attached to the finals rows: the frozen V1-V4 inputs stay identical.
const {createHash}=require("node:crypto"),P=require("../src/nhl-power-play-evidence.cjs"),{canonicalTeam}=require("../src/team-identity-registry.cjs");
const dt=Date.parse,DAY=86400000,sha=b=>createHash("sha256").update(b).digest("hex"),bytes=o=>Buffer.from(JSON.stringify(o)+"\n"),hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const BASE="morning/nhl-power-play-history/v1",WORKLOAD="morning/nhl-pp-workload-v1/games/",SPECIAL="morning/nhl-special-teams/v1/",KIND="nhl_power_play_history_game_v1";
const gameKey=id=>BASE+"/games/"+id+".json";
const directKey=id=>BASE+"/sources/"+id;
const rawReceiptKey=id=>directKey(id)+"/receipt.json";
const sameScope=(d,g)=>d?.gameId===g.eventId&&dt(d.startAt)===dt(g.startAt)&&Array.isArray(d.clubs)&&d.clubs.join("|")===g.clubs.join("|");
const validClock=(known,g,at)=>dt(g.startAt)<dt(known)&&dt(known)<=dt(at);
async function rawRead(a,k,digests){
 const raw={};for(const name of ["event","box","landing"]){const v=hash(digests?.[name])?await a.read(k+"/"+name+"-"+digests[name],{missingOk:true}):null;if(!v||sha(v)!==digests[name])throw Error("nhl_pp_history_raw_readback");raw[name]=v;}return raw;
}
// Regular-season games of the committed official finals, newest first: one start time and exactly two clubs.
function targets(finals,at,{days=100}={}){
 const m=new Map(),t=dt(at);
 for(const r of finals){
  if(r.sport!=="NHL"||r.officialFinal!==true||!/^\d{4}02\d{4}$/.test(String(r.eventId))||!(dt(r.startAt)<t-4*3600000&&dt(r.startAt)>t-days*DAY))continue;
  const g=m.get(String(r.eventId))??{eventId:String(r.eventId),startAt:r.startAt,clubs:new Set(),conflict:false};
  if(dt(g.startAt)!==dt(r.startAt))g.conflict=true;
  for(const x of [r.team,r.opponent]){const c=canonicalTeam("NHL",x);if(c)g.clubs.add(c);}
  m.set(g.eventId,g);
 }
 return [...m.values()].filter(g=>!g.conflict&&g.clubs.size===2).map(g=>({eventId:g.eventId,startAt:g.startAt,clubs:[...g.clubs].sort()})).sort((a,b)=>dt(b.startAt)-dt(a.startAt));
}
function parseGame(raw,target){
 // Never erase raw fifth-period scoring before strict validation. A nonempty or ambiguous shootout bucket
 // remains held until official source evidence establishes its exact semantics.
 const box=JSON.parse(raw.box),landing=JSON.parse(raw.landing),teams=[box.awayTeam?.abbrev,box.homeTeam?.abbrev];
 if(JSON.stringify(teams.map(x=>canonicalTeam("NHL",x)).sort())!==JSON.stringify(target.clubs))throw Error("team_mismatch");
 return P.parse(raw.event.toString("utf8"),box,landing,{eventId:target.eventId,startAt:target.startAt,teams})
  .map(r=>({playerId:r.playerId,team:r.team,pp:r.ppSeconds,total:r.totalSeconds}));
}
// The pregame role collector already holds the same three sources for some games: use those bytes, no request.
async function retained(a,target,at){
 const k=WORKLOAD+target.eventId,rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb)return null;
 const r=JSON.parse(rb);if(r.kind!=="restricted_nhl_pp_workload_receipt_v1"||!hash(r.digest)||!validClock(r.readbackAt,target,at))throw Error("nhl_pp_history_retained_receipt");
 const b=await a.read(k+"/"+r.digest+".json",{missingOk:true});if(!b||sha(b)!==r.digest)throw Error("nhl_pp_history_retained_digest");
 const p=JSON.parse(b);if(p.kind!=="restricted_nhl_pp_workload_v1"||p.gameId!==target.eventId||dt(p.startAt)!==dt(target.startAt)||!Array.isArray(p.teams)||p.teams.map(x=>canonicalTeam("NHL",x)).sort().join("|")!==target.clubs.join("|")||!validClock(p.observedAt,target,r.readbackAt))throw Error("nhl_pp_history_retained_scope");
 return {raw:await rawRead(a,k,p.digests),digests:p.digests,knownAt:r.readbackAt};
}
async function directRetained(a,g,at){
 const b=await a.read(rawReceiptKey(g.eventId),{missingOk:true});if(!b)return null;
 const r=JSON.parse(b);if(r.kind!=="nhl_pp_history_raw_receipt_v1"||!sameScope(r,g)||!validClock(r.observedAt,g,at))throw Error("nhl_pp_history_raw_receipt");
 return {raw:await rawRead(a,directKey(g.eventId),r.digests),digests:r.digests,knownAt:r.observedAt};
}
const countFailure=(out,e)=>{const code=/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"source_failed";out.failures[code]=(out.failures[code]??0)+1;P.countFailureDetail(out.failureDetails,e);return code;};
async function collect(a,games,{clock=()=>new Date().toISOString(),client=fetch,store=require("./morning-board-identity-join.cjs").immutable,protectedWindow=require("./challenger-pregame-snapshot.cjs").protectedWindow,maxGames=400,maxRequests=1200,delayMs=1000}={}){
 const out={kind:"nhl_power_play_history_run_v1",games:games.length,already:0,specialTeams:0,attemptedToday:0,stored:0,fromRetained:0,requests:0,failures:{},failureDetails:{},stoppedBy:null};
 const urls=require("./collect-nhl-power-play-workload.cjs").urls;let attempted=0;
 for(const g of games){
  if(protectedWindow(dt(clock()))){out.stoppedBy="protected_window";break;}
  if(attempted>=maxGames||out.requests+3>maxRequests){out.stoppedBy="limit";break;}
  if(await a.read(gameKey(g.eventId),{missingOk:true})){out.already++;continue;}
  if(await a.read(SPECIAL+g.eventId+".json",{missingOk:true})){out.specialTeams++;continue;}
  try{
   const at=clock();let src=await retained(a,g,at)??await directRetained(a,g,at);
   if(!src){
    if(!await a.putIfAbsent(BASE+"/attempts/"+g.eventId+"/"+at.slice(0,10)+".json",bytes({observedAt:at}))){out.attemptedToday++;continue;}
    attempted++;src={raw:{},digests:{},knownAt:null};
    for(const [name,url] of Object.entries(urls(g.eventId))){
     if(delayMs&&out.requests)await new Promise(r=>setTimeout(r,delayMs));
     out.requests++;const r=await client(url,{redirect:"error",signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error("http_"+r.status);
     const b=Buffer.from(await r.arrayBuffer());if(!b.length||b.length>2e6)throw Error("source_size");src.raw[name]=b;src.digests[name]=sha(b);
    }
    for(const [name,b] of Object.entries(src.raw))await store(a,directKey(g.eventId)+"/"+name+"-"+src.digests[name],b);
    src.knownAt=clock();await store(a,rawReceiptKey(g.eventId),bytes({kind:"nhl_pp_history_raw_receipt_v1",gameId:g.eventId,startAt:g.startAt,clubs:g.clubs,observedAt:src.knownAt,digests:src.digests}));
   }else out.fromRetained++;
   const players=parseGame(src.raw,g);
   if(protectedWindow(dt(clock()))){out.stoppedBy="protected_window";break;}
   await store(a,gameKey(g.eventId),bytes({kind:KIND,gameId:g.eventId,startAt:g.startAt,clubs:g.clubs,observedAt:src.knownAt??clock(),digests:src.digests,players}));out.stored++;
  }catch(e){
   const code=countFailure(out,e);
   if(["http_401","http_403","http_429"].includes(code)){out.stoppedBy=code;break;}
  }
 }
 return out;
}
// Archive-only audit. Reparse exact stored source digests; never fetch, silently clear a fifth bucket, or write rows.
async function audit(a,games,{at,protectedWindow=()=>false,clock=Date.now}={}){
 const out={kind:"nhl_pp_history_raw_audit_v1",games:games.length,storedVerified:0,storedHeld:0,specialTeamsPresent:0,rawEligible:0,rawRejected:0,rawUnavailable:0,requests:0,failures:{},failureDetails:{},stoppedBy:null};
 if(!Number.isFinite(dt(at)))throw Error("nhl_pp_history_audit_clock");
 for(let i=0;i<games.length;i+=8){if(protectedWindow(clock())){out.stoppedBy="protected_window";break;}
  await Promise.all(games.slice(i,i+8).map(async g=>{let stored=false;try{
   const b=await a.read(gameKey(g.eventId),{missingOk:true});stored=!!b;
   if(stored){const d=JSON.parse(b);if(d.kind!==KIND||!sameScope(d,g)||!validClock(d.observedAt,g,at)||!Array.isArray(d.players))throw Error("nhl_pp_history_archive_contract");
    // The exact digest paths may reside in either the independent workload archive or the historical archive.
    let raw;try{raw=await rawRead(a,directKey(g.eventId),d.digests);}catch(e){if(e.message!=="nhl_pp_history_raw_readback")throw e;const p=await retained(a,g,at);if(!p||["event","box","landing"].some(k=>p.digests[k]!==d.digests?.[k]))throw e;raw=p.raw;}
    if(JSON.stringify(parseGame(raw,g))!==JSON.stringify(d.players))throw Error("nhl_pp_history_archive_reparse");out.storedVerified++;return;
   }
   if(await a.read(SPECIAL+g.eventId+".json",{missingOk:true})){out.specialTeamsPresent++;return;}
   const src=await retained(a,g,at)??await directRetained(a,g,at);if(!src){out.rawUnavailable++;return;}parseGame(src.raw,g);out.rawEligible++;
  }catch(e){out[stored?"storedHeld":"rawRejected"]++;countFailure(out,e);}}));
 }
 return out;
}
// playerId -> [{eventId,startAt,team,pp,availableAt}] of the archived games, each at the clock it was archived.
async function load(a,finals,at,opts){
 const games=targets(finals,at,opts),players=new Map(),counts={games:games.length,found:0,unreadable:0,rows:0};
 for(let i=0;i<games.length;i+=16)for(const [g,b] of await Promise.all(games.slice(i,i+16).map(async g=>[g,await a.read(gameKey(g.eventId),{missingOk:true}).catch(()=>undefined)]))){
  if(b===undefined){counts.unreadable++;continue;}if(!b)continue;
  let d;try{d=JSON.parse(b);}catch{counts.unreadable++;continue;}
  if(d.kind!==KIND||d.gameId!==g.eventId||dt(d.startAt)!==dt(g.startAt)||!(dt(d.startAt)<dt(d.observedAt)&&dt(d.observedAt)<=dt(at))||!Array.isArray(d.players)){counts.unreadable++;continue;}
  counts.found++;
  for(const p of d.players)if(Number.isFinite(p.pp)&&p.pp>=0){const id=String(p.playerId);(players.get(id)??players.set(id,[]).get(id)).push({eventId:g.eventId,startAt:g.startAt,team:p.team,pp:p.pp,availableAt:d.observedAt});counts.rows++;}
 }
 return {players,counts};
}
module.exports={targets,parseGame,collect,load,audit,gameKey};
if(require.main===module)(async()=>{
 const at=new Date().toISOString(),finals=require("./morning-paper-research.cjs").history(require("node:path").join(__dirname,".."),at,{sport:"NHL",context:true});
 const archive=require("./morning-board-identity-join.cjs").archiveFrom(process.env),games=targets(finals,at);
 console.log(JSON.stringify(process.argv.includes("--audit-only")?await audit(archive,games,{at,protectedWindow:require("./challenger-pregame-snapshot.cjs").protectedWindow}):await collect(archive,games)));
})().catch(e=>{console.error("NHL power-play history stopped safely:",/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unclassified");process.exitCode=1;});
