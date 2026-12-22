"use strict";
// Daily NHL skater position packet for the morning positionShadow (scripts/morning-court-ice-role-shadow.cjs).
// Source: official NHL api-web final boxscores (free, public). The previous builder
// (scripts/nhl-role-usage-challenger.py) read the NHL stats REST API, which since mid-December answers every
// game-level query with "Unsupported request (GAME_OR_PLAYER_ID)" / "(GAME_DATE)", so no packet could be built.
// Each boxscore is cross-checked against the committed official finals archive wherever the archive holds the
// same player: any disagreement drops the whole game. Sides must list exactly 18 dressed skaters.
const role=require("./morning-court-ice-role-shadow.cjs");
const {sha}=require("./morning-board-identity-join.cjs");
const dt=Date.parse,DAY=86400000;
const POS={C:"C",L:"LW",R:"RW",D:"D"};
const STATS=["sog","goals","assists","points","blockedShots","hits"];
const minutes=toi=>{const m=/^(\d{1,2}):([0-5]\d)$/.exec(toi??"");return m?+m[1]+ +m[2]/60:null;};
const team=x=>typeof x==="string"&&/^[A-Z]{2,3}$/.test(x);
function boxRows(d){
 if(d?.gameType!==2||!["OFF","FINAL"].includes(d.gameState)||!/^\d{4}02\d{4}$/.test(String(d.id))||!Number.isFinite(dt(d.startTimeUTC)))return null;
 const home=d.homeTeam?.abbrev,away=d.awayTeam?.abbrev;
 if(!team(home)||!team(away)||home===away)return null;
 const out=[];
 for(const [key,club,opponent] of [["homeTeam",home,away],["awayTeam",away,home]]){
  const roster=d.playerByGameStats?.[key];
  const skaters=[...(roster?.forwards??[]),...(roster?.defense??roster?.defensemen??[])];
  if(skaters.length!==18)return null;
  for(const p of skaters){
   const position=POS[p.position],mins=minutes(p.toi),stats={};
   for(const k of STATS){if(!Number.isSafeInteger(p[k])||p[k]<0)return null;stats[k]=p[k];}
   if(!position||!Number.isSafeInteger(p.playerId)||p.playerId<=0||!(mins>0&&mins<=75))return null;
   out.push({eventId:String(d.id),playerId:String(p.playerId),team:club,opponent,startAt:new Date(dt(d.startTimeUTC)).toISOString(),position,minutes:mins,stats});
  }
 }
 return new Set(out.map(r=>r.playerId)).size===36?out:null;
}
// Committed official finals keyed by event, then player: stats a retained final already recorded must match.
function archiveIndex(docs){
 const m=new Map();
 for(const d of docs??[])if(d?.kind==="nhl_official_recent_final_stats_v1")for(const g of d.games??[])for(const r of g.rows??[]){
  const k=String(g.event?.eventId)+"\0"+String(r.playerId);m.set(k,[...(m.get(k)??[]),{team:r.team,stats:r.stats??{}}]);
 }
 return m;
}
// Returns null when every retained value matches, else the first disagreeing field.
function disagreement(rows,index){
 for(const r of rows)for(const x of index.get(r.eventId+"\0"+r.playerId)??[]){
  if(x.team!==r.team)return "team";
  for(const k of STATS)if(Object.hasOwn(x.stats,k)&&x.stats[k]!==r.stats[k])return k;
 }
 return null;
}
// boxes: [{raw:Buffer}] official boxscores. Returns {packet,diagnostics}; packet passes role.validate().
function build(boxes,at,docs=[],{days=60}={}){
 if(!Number.isFinite(dt(at)))throw Error("invalid_packet_clock");
 const index=archiveIndex(docs),diagnostics={boxes:boxes.length,incomplete:0,archiveDisagreement:0,disagreementBy:{},outsideWindow:0,kept:0},seen=new Set(),rows=[],digests=[];
 for(const {raw} of boxes){
  let d;try{d=JSON.parse(raw);}catch{diagnostics.incomplete++;continue;}
  const r=boxRows(d);
  if(!r){diagnostics.incomplete++;continue;}
  if(seen.has(r[0].eventId))continue;
  if(!(dt(r[0].startAt)<dt(at))||dt(at)-dt(r[0].startAt)>days*DAY){diagnostics.outsideWindow++;continue;}
  const bad=disagreement(r,index);
  if(bad){diagnostics.archiveDisagreement++;diagnostics.disagreementBy[bad]=(diagnostics.disagreementBy[bad]??0)+1;continue;}
  seen.add(r[0].eventId);rows.push(...r);digests.push(sha(raw));diagnostics.kept++;
 }
 if(!rows.length)throw Error("no_complete_nhl_games");
 rows.sort((a,b)=>dt(a.startAt)-dt(b.startAt)||a.eventId.localeCompare(b.eventId)||a.team.localeCompare(b.team)||a.playerId.localeCompare(b.playerId));
 const packet={kind:"independent_court_ice_position_packet_v2",sport:"NHL",observedAt:new Date(dt(at)).toISOString(),sourceDigests:[...new Set(digests)].sort(),rows};
 role.validate(packet);
 return {packet,diagnostics};
}
async function fetchBytes(url){
 for(let i=0;i<3;i++){
  const r=await fetch(url,{headers:{accept:"application/json","user-agent":"Mozilla/5.0"},signal:AbortSignal.timeout(20000)});
  if(r.ok)return Buffer.from(await r.arrayBuffer());
  if([401,403].includes(r.status))throw Error("nhl_source_denied");
  await new Promise(f=>setTimeout(f,1500*(i+1)));
 }
 throw Error("nhl_source_unavailable");
}
async function collect(at,{days=35,fetcher=fetchBytes}={}){
 const ids=new Set();
 for(let i=1;i<=days;i++){
  const day=new Date(dt(at)-i*DAY).toISOString().slice(0,10);
  try{for(const g of JSON.parse(await fetcher("https://api-web.nhle.com/v1/score/"+day)).games??[])
   if(g.gameType===2&&["OFF","FINAL"].includes(g.gameState))ids.add(String(g.id));}catch(e){if(e.message==="nhl_source_denied")throw e;}
 }
 const list=[...ids].sort(),boxes=[];
 for(let i=0;i<list.length;i+=6)boxes.push(...(await Promise.all(list.slice(i,i+6).map(async id=>{
  try{return {raw:await fetcher("https://api-web.nhle.com/v1/gamecenter/"+id+"/boxscore")};}catch(e){if(e.message==="nhl_source_denied")throw e;return null;}
 }))).filter(Boolean));
 return {games:list.length,boxes};
}
if(require.main===module)(async()=>{
 const persist=process.argv.includes("--persist"),at=new Date().toISOString();
 const {archiveFrom}=require("./morning-board-identity-join.cjs");
 const store=persist?archiveFrom(process.env):null;
 // One packet per day: the 04:40 PT backup cron does nothing once the 03:10 packet is retained.
 if(store&&await store.read("morning/position-shadow-v2/NHL/"+at.slice(0,10)+"/receipt.json",{missingOk:true}))
  return console.log(JSON.stringify({status:"daily_position_packet_already_retained",sourceRequests:0,paidRequests:0}));
 const {archive}=require("./report-native-workload-matchup.cjs");
 const {games,boxes}=await collect(at),{packet,diagnostics}=build(boxes,at,archive(require("node:path").resolve(__dirname,".."),"NHL"));
 const teams=new Set(packet.rows.map(r=>r.team)).size;
 console.log(JSON.stringify({kind:"nhl_position_packet_build_v2",at,scheduledGames:games,...diagnostics,teams,rows:packet.rows.length,paidRequests:0,rawRowsPublished:0}));
 if(teams!==32)throw Error("league_coverage_insufficient");
 if(store)console.log(JSON.stringify(await role.persist(Buffer.from(JSON.stringify(packet)),store)));
})().catch(e=>{console.error(JSON.stringify({status:/^[a-z_]+$/.test(e.message)?e.message:"nhl_position_packet_unverified"}));process.exitCode=1;});
module.exports={build,boxRows,collect};
