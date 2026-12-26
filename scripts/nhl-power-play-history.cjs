"use strict";
// Per-player power-play seconds of finished NHL games, for V5 only. The shift charts behind the special-teams archive are
// no longer published for most games of this season, so this reads the league's own Event Summary, box score and landing
// page instead (free, no key) and keeps a game only when all three agree (src/nhl-power-play-evidence.cjs).
// Nothing is attached to the finals rows: the frozen V1-V4 inputs stay identical.
const {createHash}=require("node:crypto"),P=require("../src/nhl-power-play-evidence.cjs"),{canonicalTeam}=require("../src/team-identity-registry.cjs");
const dt=Date.parse,DAY=86400000,sha=b=>createHash("sha256").update(b).digest("hex"),bytes=o=>Buffer.from(JSON.stringify(o)+"\n"),hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const BASE="morning/nhl-power-play-history/v1",WORKLOAD="morning/nhl-pp-workload-v1/games/",SPECIAL="morning/nhl-special-teams/v1/",KIND="nhl_power_play_history_game_v1";
const gameKey=id=>BASE+"/games/"+id+".json";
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
// The landing page lists the deciding shootout attempt as a fifth-period goal. By rule it is no player's goal, so it is
// left out before the check, which then still requires a tied score plus one.
function withoutShootoutGoals(landing){
 const periods=landing?.summary?.scoring;
 if(landing?.periodDescriptor?.periodType!=="SO"||!Array.isArray(periods)||periods[4]?.periodDescriptor?.periodType!=="SO"||!Array.isArray(periods[4].goals))return landing;
 return {...landing,summary:{...landing.summary,scoring:periods.map((p,i)=>i===4?{...p,goals:[]}:p)}};
}
function parseGame(raw,target){
 const box=JSON.parse(raw.box),landing=withoutShootoutGoals(JSON.parse(raw.landing)),teams=[box.awayTeam?.abbrev,box.homeTeam?.abbrev];
 if(JSON.stringify(teams.map(x=>canonicalTeam("NHL",x)).sort())!==JSON.stringify(target.clubs))throw Error("team_mismatch");
 return P.parse(raw.event.toString("utf8"),box,landing,{eventId:target.eventId,startAt:target.startAt,teams})
  .map(r=>({playerId:r.playerId,team:r.team,pp:r.ppSeconds,total:r.totalSeconds}));
}
// The pregame role collector already holds the same three sources for some games: use those bytes, no request.
async function retained(a,target,at){
 const k=WORKLOAD+target.eventId,rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb)return null;
 const r=JSON.parse(rb);if(!hash(r.digest)||!(dt(r.readbackAt)<=dt(at)))return null;
 const b=await a.read(k+"/"+r.digest+".json",{missingOk:true});if(!b||sha(b)!==r.digest)return null;
 const raw={},digests=JSON.parse(b).digests??{};
 for(const name of ["event","box","landing"]){const v=hash(digests[name])?await a.read(k+"/"+name+"-"+digests[name],{missingOk:true}):null;if(!v||sha(v)!==digests[name])return null;raw[name]=v;}
 return {raw,digests,knownAt:r.readbackAt};
}
async function collect(a,games,{clock=()=>new Date().toISOString(),client=fetch,store=require("./morning-board-identity-join.cjs").immutable,protectedWindow=require("./challenger-pregame-snapshot.cjs").protectedWindow,maxGames=400,maxRequests=1200,delayMs=1000}={}){
 const out={kind:"nhl_power_play_history_run_v1",games:games.length,already:0,specialTeams:0,attemptedToday:0,stored:0,fromRetained:0,requests:0,failures:{},stoppedBy:null};
 const urls=require("./collect-nhl-power-play-workload.cjs").urls;let attempted=0;
 for(const g of games){
  if(protectedWindow(dt(clock()))){out.stoppedBy="protected_window";break;}
  if(attempted>=maxGames||out.requests+3>maxRequests){out.stoppedBy="limit";break;}
  if(await a.read(gameKey(g.eventId),{missingOk:true})){out.already++;continue;}
  if(await a.read(SPECIAL+g.eventId+".json",{missingOk:true})){out.specialTeams++;continue;}
  try{
   const at=clock();let src=await retained(a,g,at).catch(()=>null);
   if(!src){
    if(!await a.putIfAbsent(BASE+"/attempts/"+g.eventId+"/"+at.slice(0,10)+".json",bytes({observedAt:at}))){out.attemptedToday++;continue;}
    attempted++;src={raw:{},digests:{},knownAt:null};
    for(const [name,url] of Object.entries(urls(g.eventId))){
     if(delayMs&&out.requests)await new Promise(r=>setTimeout(r,delayMs));
     out.requests++;const r=await client(url,{redirect:"error",signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error("http_"+r.status);
     const b=Buffer.from(await r.arrayBuffer());if(!b.length||b.length>2e6)throw Error("source_size");src.raw[name]=b;src.digests[name]=sha(b);
    }
    for(const [name,b] of Object.entries(src.raw))await store(a,BASE+"/sources/"+g.eventId+"/"+name+"-"+src.digests[name],b);
   }else out.fromRetained++;
   const players=parseGame(src.raw,g);
   if(protectedWindow(dt(clock()))){out.stoppedBy="protected_window";break;}
   await store(a,gameKey(g.eventId),bytes({kind:KIND,gameId:g.eventId,startAt:g.startAt,clubs:g.clubs,observedAt:src.knownAt??clock(),digests:src.digests,players}));out.stored++;
  }catch(e){
   const code=/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"source_failed";out.failures[code]=(out.failures[code]??0)+1;
   if(["http_401","http_403","http_429"].includes(code)){out.stoppedBy=code;break;}
  }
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
module.exports={targets,parseGame,collect,load,gameKey};
if(require.main===module)(async()=>{
 const at=new Date().toISOString(),finals=require("./morning-paper-research.cjs").history(require("node:path").join(__dirname,".."),at,{sport:"NHL",context:true});
 console.log(JSON.stringify(await collect(require("./morning-board-identity-join.cjs").archiveFrom(process.env),targets(finals,at))));
})().catch(e=>{console.error("NHL power-play history stopped safely:",/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unclassified");process.exitCode=1;});
