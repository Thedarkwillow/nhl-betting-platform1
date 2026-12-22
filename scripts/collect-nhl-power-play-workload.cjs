"use strict";
const {createHash}=require("node:crypto"),P=require("../src/nhl-power-play-evidence.cjs"),Schedule=require("./nhl-pp-final-schedule.cjs"),dt=Date.parse,H=3600000;
const sha=b=>createHash("sha256").update(b).digest("hex"),bytes=o=>Buffer.from(JSON.stringify(o)+"\n"),hash=x=>/^[a-f0-9]{64}$/.test(x??""),now=()=>new Date().toISOString();
const root="morning/nhl-pp-workload-v1/";
const gameKey=id=>root+"games/"+id;
function eligible(rp,events,at,{lookaheadHours=6}={}){
 if(![6,24].includes(lookaheadHours))throw Error("nhl_profile_lookahead");
 if(!hash(rp?.packetSha256)||!(dt(rp.readbackAt)<=dt(at)))return [];
 const club=new Set(events.filter(e=>e.sport==="NHL"&&dt(e.observedAt)<=dt(at)&&dt(e.startAt)>dt(at)+900000&&dt(e.startAt)<=dt(at)+lookaheadHours*H).flatMap(e=>e.teams.map(t=>t.code)));
 const m=new Map();
 for(const r of rp.rows??[]){
  if(!/^\d{4}02\d{4}$/.test(r.eventId)||!(dt(r.startAt)<dt(at)-4*H&&dt(r.startAt)>dt(at)-45*24*H))continue;
  if(!club.has(r.team)&&!club.has(r.opponent))continue;
  const g=m.get(r.eventId)??{eventId:r.eventId,startAt:r.startAt,teams:[r.team,r.opponent].sort(),roster:[]};if(g.startAt!==r.startAt||g.teams.join("|")!==[r.team,r.opponent].sort().join("|"))continue;
  g.roster.push({playerId:r.playerId,team:r.team,minutes:r.minutes});m.set(r.eventId,g);
 }
 return [...m.values()].filter(g=>g.roster.length===36&&new Set(g.roster.map(r=>r.playerId)).size===36&&g.teams.every(t=>g.roster.filter(r=>r.team===t).length===18)).sort((a,b)=>dt(b.startAt)-dt(a.startAt));
}
function verifiedGames(primary,fallback){
 const m=new Map();for(const x of fallback)m.set(x.eventId,x);
 for(const g of primary){const v=m.get(g.eventId);if(v&&(v.startAt!==g.startAt||v.teams.join("|")!==g.teams.join("|")))m.delete(g.eventId);else m.set(g.eventId,g);}
 return [...m.values()].sort((a,b)=>dt(b.startAt)-dt(a.startAt));
}
const rosterReconciles=(g,parsed)=>g.roster.length===36?parsed.every(p=>g.roster.some(r=>r.playerId===p.playerId&&r.team===p.team&&Math.abs(r.minutes-p.totalSeconds/60)<=1/30)):g.roster.length===0&&hash(g.scheduleDigest)&&parsed.length===36;
function urls(id){if(!/^\d{4}02\d{4}$/.test(id))throw Error("nhl_pp_game_id");const y=Number(id.slice(0,4));return {event:"https://www.nhl.com/scores/htmlreports/"+y+(y+1)+"/ES"+id.slice(4)+".HTM",box:"https://api-web.nhle.com/v1/gamecenter/"+id+"/boxscore",landing:"https://api-web.nhle.com/v1/gamecenter/"+id+"/landing"};}
async function collect(a,rp,events,{clock=now,client=fetch,store=null,protectedWindow=null,maxGames=8}={}){
 store??=require("./morning-board-identity-join.cjs").immutable;protectedWindow??=require("./challenger-pregame-snapshot.cjs").protectedWindow;
 const at=clock(),out={status:"source_attempts_completed",eligibleGames:0,readbackGames:0,rows:0,positivePp:0,zeroPp:0,requests:0,paidRequests:0,failures:{}};
 if(protectedWindow(dt(at)))return {...out,status:"protected_window_skip"};
 const primary=eligible(rp,events,at);
 if(!primary.length){const schedule=await Schedule.collect(a,at,{clock,client,store,protectedWindow});out.scheduleRequests=schedule.requests;out.requests+=schedule.requests;out.scheduleFailures=schedule.failures;}
 const games=verifiedGames(primary,await Schedule.read(a,events,clock()));out.eligibleGames=games.length;out.scheduleDiscovered=games.filter(g=>g.scheduleDigest).length;
 let attempted=0;
 for(const g of games){
  if(attempted>=maxGames||protectedWindow(dt(clock())))break;
  const k=gameKey(g.eventId);
  if(await a.read(k+"/receipt.json",{missingOk:true}))continue;
  // At most one attempt per game UTC date, no duplicate in concurrent triggers.
  const claim=k+"/attempts/"+at.slice(0,10)+".json";
  if(!await a.putIfAbsent(claim,bytes({observedAt:clock(),positionDigest:g.scheduleDigest?null:rp.packetSha256,scheduleDigest:g.scheduleDigest??null})))continue;
  attempted++;
  try{
   const sourceUrls=urls(g.eventId),raw={},digests={};
   for(const [name,url] of Object.entries(sourceUrls)){
    if(protectedWindow(dt(clock())))throw Error("protected_window");
    out.requests++;const r=await client(url,{redirect:"error",signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error("http_"+r.status);
    const b=Buffer.from(await r.arrayBuffer());if(!b.length||b.length>2e6)throw Error("source_size");raw[name]=b;digests[name]=sha(b);
   }
   const parsed=P.parse(raw.event.toString("utf8"),JSON.parse(raw.box),JSON.parse(raw.landing),g);
   if(!rosterReconciles(g,parsed))throw Error("position_roster_mismatch");
   if(protectedWindow(dt(clock())))break;
   for(const [name,b] of Object.entries(raw))await store(a,k+"/"+name+"-"+digests[name],b);
   const observedAt=clock(),d=bytes({kind:"restricted_nhl_pp_workload_v1",gameId:g.eventId,startAt:g.startAt,teams:g.teams,observedAt,positionDigest:g.scheduleDigest?null:rp.packetSha256,scheduleDigest:g.scheduleDigest??null,digests,rows:parsed});
   const digest=sha(d);await store(a,k+"/"+digest+".json",d);
   const readbackAt=clock();if(protectedWindow(dt(readbackAt)))break;
   await store(a,k+"/receipt.json",bytes({kind:"restricted_nhl_pp_workload_receipt_v1",digest,readbackAt}));
   out.readbackGames++;out.rows+=parsed.length;out.positivePp+=parsed.filter(r=>r.ppSeconds>0).length;out.zeroPp+=parsed.filter(r=>r.ppSeconds===0).length;
  }catch(e){const code=/^[a-z_0-9]+$/.test(e.message)?e.message:"source_failed";out.failures[code]=(out.failures[code]??0)+1;if(code==="http_403"||code==="http_429")break;}
 }
 return out;
}
async function read(a,rp,events,at){
 const games=verifiedGames(eligible(rp,events,at),await Schedule.read(a,events,at)),out=[];
 for(let i=0;i<games.length;i+=8){
  const part=await Promise.all(games.slice(i,i+8).map(async g=>{
   const k=gameKey(g.eventId),rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb)return [];
   const r=JSON.parse(rb);if(r.kind!=="restricted_nhl_pp_workload_receipt_v1"||!hash(r.digest)||!(dt(r.readbackAt)<=dt(at)))return [];
   const b=await a.read(k+"/"+r.digest+".json");if(!b||sha(b)!==r.digest)throw Error("nhl_pp_archive_digest");
   const p=JSON.parse(b);if(p.kind!=="restricted_nhl_pp_workload_v1"||p.gameId!==g.eventId||p.startAt!==g.startAt||p.teams.join("|")!==g.teams.join("|")||!(hash(p.positionDigest)||hash(p.scheduleDigest)&&p.scheduleDigest===g.scheduleDigest)||!(dt(g.startAt)<dt(p.observedAt)&&dt(p.observedAt)<=dt(r.readbackAt)))throw Error("nhl_pp_archive_contract");
   const raw={};for(const name of Object.keys(urls(g.eventId))){const digest=p.digests?.[name];if(!hash(digest))throw Error("nhl_pp_source_digest");const b=await a.read(k+"/"+name+"-"+digest);if(!b||sha(b)!==digest)throw Error("nhl_pp_source_readback");raw[name]=b;}
   const fresh=P.parse(raw.event.toString("utf8"),JSON.parse(raw.box),JSON.parse(raw.landing),g);
   if(JSON.stringify(fresh)!==JSON.stringify(p.rows)||!rosterReconciles(g,fresh))throw Error("nhl_pp_readback_mismatch");
   return fresh.map(p=>({sport:"NHL",market:"powerPlayPoints",eventId:p.eventId,playerId:p.playerId,team:p.team,opponent:p.opponent,startAt:p.startAt,availableAt:r.readbackAt,officialFinal:true,value:p.powerPlayPoints,positionV2:p.position==="D"?"D":"F",workload:{unit:"power_play_minutes",value:p.ppSeconds/60},ppEvidenceDigest:r.digest}));
  }));out.push(...part.flat());
 }
 return out;
}
module.exports={collect,read,eligible,urls};
