"use strict";
// One free NHL play-by-play read per previously PP-verified game. Reuses the
// existing role source workflow and official box receipt; no new schedule.
const {createHash}=require("node:crypto"),S=require("../src/nhl-official-shot-quality-research.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex"),hash=x=>/^[a-f0-9]{64}$/.test(x??""),bytes=x=>Buffer.from(JSON.stringify(x)+"\n"),dt=Date.parse;
const root="morning/nhl-official-shot-quality-v1/games/",pp="morning/nhl-pp-workload-v1/games/";
async function collect(a,games,{clock=()=>new Date().toISOString(),client=fetch,store,protectedWindow,maxGames=8}={}){
 store??=require("./morning-board-identity-join.cjs").immutable;protectedWindow??=require("./challenger-pregame-snapshot.cjs").protectedWindow;
 const at=clock(),out={status:"source_attempts_completed",eligibleGames:0,readbackGames:0,unblockedWithCoordinates:0,missingCoordinates:0,missingBlockedShooter:0,requests:0,paidRequests:0,failures:{}};
 if(protectedWindow(dt(at)))return {...out,status:"protected_window_skip"};
 for(const g of [...new Map(games.map(g=>[g.eventId,g])).values()]){
  if(out.requests>=maxGames||protectedWindow(dt(clock())))break;
  if(!/^\d{4}02\d{4}$/.test(g.eventId)||!(dt(g.startAt)<dt(at)-4*3600000))continue;
  const k=root+g.eventId,p=pp+g.eventId;if(await a.read(k+"/receipt.json",{missingOk:true}))continue;
  try{
   const rb=await a.read(p+"/receipt.json",{missingOk:true});if(!rb)continue;const r=JSON.parse(rb);if(r.kind!=="restricted_nhl_pp_workload_receipt_v1"||!hash(r.digest)||!(dt(r.readbackAt)<=dt(at)))throw Error("shot_pp_receipt");
   const pkt=await a.read(p+"/"+r.digest+".json");if(!pkt||sha(pkt)!==r.digest)throw Error("shot_pp_digest");const d=JSON.parse(pkt);
   if(d.kind!=="restricted_nhl_pp_workload_v1"||d.gameId!==g.eventId||d.startAt!==g.startAt||!(dt(g.startAt)<dt(d.observedAt)&&dt(d.observedAt)<=dt(r.readbackAt))||!hash(d.digests?.box)||!Array.isArray(d.rows)||d.rows.length!==36)throw Error("shot_pp_contract");
   const box=await a.read(p+"/box-"+d.digests.box);if(!box||sha(box)!==d.digests.box)throw Error("shot_box_digest");
   out.eligibleGames++;if(!await a.putIfAbsent(k+"/attempts/"+at.slice(0,10)+".json",bytes({observedAt:clock(),ppDigest:r.digest})))continue;
   if(protectedWindow(dt(clock())))break;out.requests++;
   const response=await client("https://api-web.nhle.com/v1/gamecenter/"+g.eventId+"/play-by-play",{redirect:"error",signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error("http_"+response.status);
   const raw=Buffer.from(await response.arrayBuffer());if(!raw.length||raw.length>2000000)throw Error("shot_source_size");const pbpDigest=sha(raw),observedAt=clock();
   const normalized=S.parse(JSON.parse(box),JSON.parse(raw),{eventId:g.eventId,startAt:g.startAt,boxDigest:d.digests.box,pbpDigest,readbackAt:observedAt});
   if(normalized.roster.length!==36||!normalized.roster.every(x=>d.rows.some(r=>r.playerId===String(x.id)&&normalized.teams.some(t=>t.id===x.team&&t.code===r.team))))throw Error("shot_pp_roster_mismatch");
   if(protectedWindow(dt(clock())))break;
   await store(a,k+"/pbp-"+pbpDigest,raw);const normalizedBytes=bytes({...normalized,ppDigest:r.digest}),digest=sha(normalizedBytes);await store(a,k+"/"+digest+".json",normalizedBytes);
   const readbackAt=clock();if(protectedWindow(dt(readbackAt)))break;
   await store(a,k+"/receipt.json",bytes({kind:"nhl_official_shot_quality_receipt_v1",digest,readbackAt,ppDigest:r.digest}));
   out.readbackGames++;out.unblockedWithCoordinates+=normalized.shots.length;out.missingCoordinates+=normalized.missingCoordinates;out.missingBlockedShooter+=normalized.missingBlockedShooter;
  }catch(e){const c=/^[a-z_0-9]+$/.test(e.message)?e.message:"shot_source_failed";out.failures[c]=(out.failures[c]??0)+1;if(["http_401","http_403","http_429"].includes(c))break;}
 }
 return out;
}
async function read(a,games,asOf){
 const out=[];for(const game of games){const k=root+game.eventId,p=pp+game.eventId,rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb)continue;const r=JSON.parse(rb);
  if(r.kind!=="nhl_official_shot_quality_receipt_v1"||!hash(r.digest)||!hash(r.ppDigest)||!Number.isFinite(dt(r.readbackAt)))throw Error("shot_archive_receipt");if(!(dt(r.readbackAt)<=dt(asOf)))continue;
  const raw=await a.read(k+"/"+r.digest+".json");if(!raw||sha(raw)!==r.digest)throw Error("shot_packet_digest");const n=JSON.parse(raw);
  if(n.eventId!==game.eventId||n.startAt!==game.startAt||n.ppDigest!==r.ppDigest||!hash(n.boxDigest)||!hash(n.pbpDigest)||!(dt(n.readbackAt)<=dt(r.readbackAt)))throw Error("shot_packet_contract");
  const ppReceipt=await a.read(p+"/receipt.json",{missingOk:true});if(!ppReceipt)throw Error("shot_pp_readback_missing");
  const pr=JSON.parse(ppReceipt);if(pr.kind!=="restricted_nhl_pp_workload_receipt_v1"||pr.digest!==r.ppDigest||!(dt(pr.readbackAt)<=dt(n.readbackAt)))throw Error("shot_pp_readback_receipt");
  const pkt=await a.read(p+"/"+pr.digest+".json");if(!pkt||sha(pkt)!==pr.digest)throw Error("shot_pp_readback_digest");
  const pd=JSON.parse(pkt);if(pd.kind!=="restricted_nhl_pp_workload_v1"||pd.gameId!==game.eventId||pd.startAt!==game.startAt||pd.digests?.box!==n.boxDigest||!(dt(pd.observedAt)<=dt(pr.readbackAt))||!Array.isArray(pd.rows)||pd.rows.length!==36)throw Error("shot_pp_readback_contract");
  const box=await a.read(p+"/box-"+n.boxDigest),pbp=await a.read(k+"/pbp-"+n.pbpDigest);if(!box||!pbp||sha(box)!==n.boxDigest||sha(pbp)!==n.pbpDigest)throw Error("shot_source_readback");
  const fresh=S.parse(JSON.parse(box),JSON.parse(pbp),{eventId:game.eventId,startAt:game.startAt,boxDigest:n.boxDigest,pbpDigest:n.pbpDigest,readbackAt:n.readbackAt});
  if(JSON.stringify({...fresh,ppDigest:r.ppDigest})!==JSON.stringify(n))throw Error("shot_normalized_readback");if(fresh.roster.length!==36||!fresh.roster.every(x=>pd.rows.some(v=>v.playerId===String(x.id)&&fresh.teams.some(t=>t.id===x.team&&t.code===v.team))))throw Error("shot_pp_readback_roster");out.push({...fresh,ppDigest:r.ppDigest,readbackAt:r.readbackAt});
 }return out;
}
module.exports={collect,read};

