"use strict";
// Reads the listed positions already held for V5 (no provider request, nothing written):
//  NFL  nflverse weekly positions committed in research/independent-native (digest checked, CC BY 4.0)
//  NHL  the listed game position in the committed official final box scores
//  NBA  the position printed on archived PrizePicks partner boards (owner-approved source), joined to the official
//       player id by exact name and team in the committed official finals; two possible ids leave the player out
//  All  the archived current team rosters, only where the source above gives no single position
//  NHL  the archived daily box-score packet (official api-web), for defensemen's goals, points, shots and blocks that
//       the committed finals mostly lack; used only as what a defense allowed, never as a player's own history
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const {build}=require("../src/v5-player-positions.cjs"),{canonicalTeam}=require("../src/team-identity-registry.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex");
const norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
// The scheduled partner NBA pull was approved on December 13 (Pacific).
const NBA_FROM="2026-12-13",NBA_DAYS=45;
function nfl(root,at){
 const dir=path.join(root,"research/independent-native/nfl-weekly-position-history"),out=new Map();
 if(!fs.existsSync(dir))return [];
 for(const f of fs.readdirSync(dir)){
  if(!/^[a-f0-9]{64}\.json$/.test(f))continue;
  const b=fs.readFileSync(path.join(dir,f));if(sha(b)!==f.slice(0,64))throw Error("nfl_position_digest");
  const d=JSON.parse(b);
  if(d.kind!=="independent_nfl_weekly_positions_v1"||d.sourceUrl!=="https://github.com/nflverse/nflverse-data"||!Array.isArray(d.groups)||
   !(dt(d.upstreamPublishedAt)<=dt(at)))continue;
  // Each weekly packet repeats the season; keep the first clock of every listing.
  for(const [playerId,team,position,weeks] of d.groups)for(const week of weeks??[]){
   const k=JSON.stringify([playerId,team,position,d.season,week]),old=out.get(k);
   if(!old||dt(d.upstreamPublishedAt)<dt(old.knownAt))out.set(k,{sport:"NFL",playerId,team,position,season:d.season,week,knownAt:d.upstreamPublishedAt});
  }
 }
 return [...out.values()];
}
function nhl(documents,at){
 const out=new Map();
 for(const d of documents){
  if(d.kind!=="nhl_official_recent_final_stats_v1"||!(dt(d.observedAt)<=dt(at)))continue;
  for(const g of d.games??[])for(const p of g.rows??[]){
   if(p.appeared!==true||!p.listedGamePosition)continue;
   const k=p.playerId+"|"+p.listedGamePosition,old=out.get(k);
   if(!old||dt(d.observedAt)<dt(old.knownAt))out.set(k,{sport:"NHL",playerId:p.playerId,position:p.listedGamePosition,knownAt:d.observedAt});
  }
 }
 return [...out.values()];
}
// Per team and exact name: every official id held by the cutoff, each with the first capture that established it.
function nbaIds(documents,at){
 const m=new Map();
 for(const d of documents){
  if(d.kind!=="nba_official_web_final_history_v1"||d.officialFinalClockVerified!==true||!(dt(d.capturedAt)<=dt(at)))continue;
  for(const p of d.rows??[])if(p.identityVerified===true&&p.appeared===true&&p.player&&p.team){
   const team=canonicalTeam("NBA",p.team);if(!team)continue;
   const k=team+"|"+norm(p.player),ids=m.get(k)??m.set(k,new Map()).get(k),id=String(p.playerId),old=ids.get(id);
   if(!old||dt(d.capturedAt)<dt(old))ids.set(id,d.capturedAt);
  }
 }
 return m;
}
async function nba(a,ids,at){
 const out=new Map(),counts={boards:0,unreadable:0,listed:0,unmatched:0},seen=new Set(),I=Object.fromEntries(COLUMNS.map((k,i)=>[k,i]));
 const slots=[];for(let i=0;i<NBA_DAYS;i++){const {date}=dayClock(dt(at)-i*86400000);if(date<NBA_FROM)break;slots.push([date,"06"],[date,"09"]);}
 for(const [date,slot] of slots){
  const base=["morning",date,slot,"partner-prizepicks","NBA"].join("/");
  try{
   const rb=await a.read(base+"-scheduled-receipt.json",{missingOk:true});if(!rb)continue;
   const r=JSON.parse(rb);if(r.kind!=="scheduled_direct_partner_scope_receipt_v1"||r.sport!=="NBA"||!(dt(r.readbackAt)<=dt(at)))continue;
   const b=await a.read(base+".json",{missingOk:true});if(!b||sha(b)!==r.sha256){counts.unreadable++;continue;}
   const d=JSON.parse(b);if(d.source!=="partner-api.prizepicks.com"||JSON.stringify(d.columns)!==JSON.stringify(COLUMNS)){counts.unreadable++;continue;}
   counts.boards++;
   for(const row of d.rows){
    const name=row[I.player],team=canonicalTeam("NBA",row[I.team]),position=row[I.position];
    if(!name||!team||!position||row[I.combo]===true)continue;
    const who=team+"|"+norm(name),found=ids.get(who);
    if(!seen.has(who)){seen.add(who);counts.listed++;if(found?.size!==1)counts.unmatched++;}
    if(found?.size!==1)continue;
    // The position is known only once both the board and the player's official id are held.
    const [playerId,identityAt]=[...found][0],knownAt=dt(identityAt)>dt(r.readbackAt)?identityAt:r.readbackAt,k=playerId+"|"+position,old=out.get(k);
    if(!old||dt(knownAt)<dt(old.knownAt))out.set(k,{sport:"NBA",playerId,position,knownAt});
   }
  }catch{counts.unreadable++;}
 }
 return {listings:[...out.values()],counts};
}
// Roster listings are of the current season's players and carry the roster packet's own archive clock.
// Both archives return only their newest packet, which can be later than an offer made this morning, so earlier ones are
// read too and every listing or game keeps the first clock it was archived at.
const EARLIER=[0,12,24,48,72].map(h=>h*3600000);
const clocks=at=>EARLIER.map(ms=>new Date(dt(at)-ms).toISOString());
async function rosters(a,at,identity){
 const out=[],events=(await Promise.all(clocks(at).map((t,i)=>identity(a,t).catch(e=>{if(!i)throw e;return {events:[]};})))).flatMap(x=>x.events);
 for(const e of events)if(dt(e.observedAt)<=dt(at))for(const p of e.roster??[])if(p.position&&p.positionConflict!==true)out.push({sport:e.sport,playerId:String(p.playerId),position:p.position,knownAt:e.observedAt});
 return out;
}
const NHL_REFERENCE=["goals","points","sog","blockedShots","hits"];
async function nhlReference(a,at,readPacket){
 const packets=new Map();
 for(const d of await Promise.all(clocks(at).map((t,i)=>readPacket(a,"NHL",t).catch(e=>{if(!i)throw e;return null;}))))if(d)packets.set(d.readbackAt,d);
 const rows=[],listings=new Map(),seen=new Set();
 for(const d of [...packets.values()].sort((x,y)=>dt(x.readbackAt)-dt(y.readbackAt)))for(const r of d.rows){
  const k=r.eventId+"|"+r.playerId;if(seen.has(k))continue;seen.add(k);
  if(!listings.has(r.playerId+r.position))listings.set(r.playerId+r.position,{sport:"NHL",playerId:r.playerId,position:r.position,knownAt:d.readbackAt});
  for(const market of NHL_REFERENCE)if(Number.isSafeInteger(r.stats?.[market]))rows.push({sport:"NHL",market,playerId:r.playerId,eventId:r.eventId,team:r.team,opponent:r.opponent,startAt:r.startAt,availableAt:d.readbackAt,value:r.stats[market],officialFinal:true,workload:{unit:"ice_minutes",value:r.minutes}});}
 return {rows,listings:[...listings.values()]};
}
async function load(a,root,at,{identity=require("./current-independent-identity.cjs").read,readPacket=require("./morning-court-ice-role-shadow.cjs").readPacket,finals=null,offers=null,documents=sport=>require("./morning-paper-research.cjs").finalArchive(root,sport)}={}){
 const listings=[],diagnostics={unavailable:[]};
 const part=async(sport,f)=>{try{listings.push(...await f());}catch{diagnostics.unavailable.push(sport);}};
 await part("NFL",()=>nfl(root,at));
 await part("NHL",()=>nhl(documents("NHL"),at));
 await part("NBA",async()=>{const x=await nba(a,nbaIds(documents("NBA"),at),at);diagnostics.nbaBoards=x.counts;return x.listings;});
 const fallback=[];let referenceRows=[],powerPlay=null,gameEvidence=null,lineMovement=null;
 await part("rosters",async()=>{fallback.push(...await rosters(a,at,identity));return [];});
 await part("NHL box-score packet",async()=>{const x=await nhlReference(a,at,readPacket);referenceRows=x.rows;fallback.push(...x.listings);return [];});
 if(finals)await part("NHL power play",async()=>{const x=await require("./nhl-power-play-history.cjs").load(a,finals,at);powerPlay=x.players;diagnostics.powerPlay=x.counts;return [];});
 if(offers){
  await part("game conditions",async()=>{const seen=new Map();
   for(const x of await Promise.all(clocks(at).map((t,i)=>identity(a,t).catch(e=>{if(!i)throw e;return {events:[]};}))))for(const e of x.events)if(dt(e.observedAt)<=dt(at)){const k=e.sport+"|"+e.eventId,o=seen.get(k);if(!o||dt(e.observedAt)<dt(o.observedAt))seen.set(k,{sport:e.sport,eventId:e.eventId,startAt:e.startAt,teams:e.teams,observedAt:e.observedAt});}
   const facts=await require("./v5-game-facts.cjs").load(a,at);gameEvidence={events:[...seen.values()],facts:facts.facts,now:dt(at)};diagnostics.gameConditions={events:seen.size,...facts.counts};return [];});
  await part("line movement",async()=>{const M=require("./v5-line-movement.cjs"),x=await M.load(a,M.datesFor(offers));lineMovement=x.forOffer;diagnostics.lineMovement=x.counts;return [];});
 }
 const positions=build(listings,{fallback,referenceRows,powerPlay,gameEvidence,lineMovement});diagnostics.listings=positions.counts;diagnostics.referenceRows=referenceRows.length;
 return {positions,diagnostics};
}
module.exports={rosters,nhlReference,load,nfl,nhl,nba,nbaIds};
