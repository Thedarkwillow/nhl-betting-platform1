"use strict";
// NFL playoff games are archived apart from the regular season (scripts/nfl-postseason-history.py), so the 272-game
// season checks never see them. Forecast, identity and grading readers get both; evaluation keeps them apart.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const DIR="research/pickfinder-public-nfl-v1/postseason",KIND="nflverse_public_native_postseason_v1",TYPES=new Set(["WC","DIV","CON","SB"]);
const sha=x=>createHash("sha256").update(x).digest("hex");
// The regular season has 18 weeks since 2021; nflverse numbers playoff weeks from 19 in the game id.
const isPostseasonEvent=id=>/^\d{4}_(?:19|2[0-2])_[A-Z]{2,3}_[A-Z]{2,3}$/.test(String(id??""));
const isPostseasonRow=r=>r?.sport==="NFL"&&isPostseasonEvent(r.eventId);
const valid=(d,season)=>d?.kind===KIND&&d.season===season&&d.attribution?.url==="https://github.com/nflverse/nflverse-data"&&
 d.attribution?.licenseUrl==="https://creativecommons.org/licenses/by/4.0/"&&typeof d.observedAt==="string"&&d.observedAt.endsWith("Z")&&Number.isFinite(Date.parse(d.observedAt))&&
 [d.games,d.rosters,d.playerRows].every(Array.isArray)&&d.games.every(g=>TYPES.has(g?.gameType)&&g.season===season&&isPostseasonEvent(g.gameId));
// Newest verified playoff document of one season at a cutoff, or null. cache works as in readDocs().
function read(root,season,{notAfter=null,cache=null}={}){
 const dir=path.join(root,DIR);if(!fs.existsSync(dir))return null;
 let best=null;
 for(const f of fs.readdirSync(dir)){
  if(!/^[a-f0-9]{64}\.json$/.test(f))continue;
  const file=path.join(dir,f),st=cache?fs.statSync(file):null,k=cache?[file,st.size,st.mtimeMs].join("|"):null;
  let d=cache?.get(k);
  if(d===undefined){const b=fs.readFileSync(file);d=sha(b)===f.slice(0,64)?JSON.parse(b):null;cache?.set(k,d);}
  if(!d||!valid(d,season)||(notAfter!==null&&Date.parse(d.observedAt)>Date.parse(notAfter)))continue;
  if(!best||Date.parse(d.observedAt)>Date.parse(best.doc.observedAt))best={doc:d,digest:f.slice(0,64)};
 }
 return best;
}
// One season as its readers expect it. Neither source document is changed. The evidence clock is the later of the two, so
// nothing looks available earlier than it was. Playoff-week rosters come from the playoff document once it has them.
function merge(item,post){
 if(!post)return item;
 const d=item.doc,p=post.doc,known=new Set(d.games.map(g=>g.gameId)),weeks=new Set(p.rosters.map(r=>r.week));
 if(p.games.some(g=>known.has(g.gameId)))throw Error("Playoff game already in the regular-season archive.");
 return {...item,postseasonDigest:post.digest,doc:{...d,observedAt:Date.parse(p.observedAt)>Date.parse(d.observedAt)?p.observedAt:d.observedAt,
  games:[...d.games,...p.games],playerRows:[...d.playerRows,...p.playerRows],
  ...(Array.isArray(d.rosters)?{rosters:[...d.rosters.filter(r=>!weeks.has(r.week)),...p.rosters]}:{})}};
}
// Where facts derived from one part of a season find the native document they were reconciled against.
const nativeSource=post=>post?{dir:DIR,accepts:(d,season)=>valid(d,season)}:
 {dir:"research/pickfinder-public-nfl-v1/season",accepts:(d,season)=>d?.kind==="nflverse_public_native_history_v1"&&d.season===season};
module.exports={DIR,KIND,nativeSource,isPostseasonEvent,isPostseasonRow,read,merge};
