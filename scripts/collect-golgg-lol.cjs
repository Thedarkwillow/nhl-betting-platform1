"use strict";
// gol.gg League of Legends per-game player statistics. Owner-reported full permission (2026-12-07).
// One request for the season player list (name -> gol.gg id), then one request per player match list, which
// carries per-game KDA, CS/min, champion, result, date, tournament and the game id. Cells are mapped by the
// table's own headers and validated. Courtesy limits: identifying user agent, 5 s between pages, bounded per
// run, robots-disallowed paths never requested, stop on 401/403/429.
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const ORIGIN="https://gol.gg",SEASON="S16";
const UA="nhl-betting-platform1-research/1.0 (owner-permitted statistics research; github.com/Thedarkwillow/nhl-betting-platform1)";
const BASE="morning/esports-golgg-lol-v1";
const text=h=>h.replace(/<[^>]+>/g," ").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").replace(/&#0?39;/g,"'").replace(/\s+/g," ").trim();
const norm=s=>String(s).normalize("NFKD").replace(/[̀-ͯ]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");

function tables(html){
 return [...html.matchAll(/<table[\s\S]*?<\/table>/gi)].map(t=>{
  const headers=[...t[0].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map(m=>text(m[1]));
  const rows=[...t[0].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(r=>[...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(c=>c[1])).filter(r=>r.length);
  return {headers,rows};
 });
}
// Every listed player, also players who share a name. A season without games gives an empty list.
function playerRows(html){
 const t=tables(html).find(x=>x.headers[0]==="Player"&&x.headers.includes("Avg kills"));
 if(!t)throw Error("player_table_missing");
 const out=[];
 for(const r of t.rows){const m=/player-stats\/(\d+)\//.exec(r[0]);const name=text(r[0]);const games=Number(text(r[t.headers.indexOf("Games")]??""));
  if(m&&name)out.push({playerId:Number(m[1]),name,games:Number.isFinite(games)?games:null});}
 return out;
}
function playerIndex(html){
 const out=new Map();
 for(const p of playerRows(html)){const prev=out.get(norm(p.name));
  // Two players can share a name: the last one still wins here, but the entry says so.
  if(prev&&(prev.ambiguous||prev.playerId!==p.playerId))p.ambiguous=true;out.set(norm(p.name),p);}
 return out;
}
function matchRows(html){
 const t=tables(html).find(x=>["Champion","Result","KDA","Game"].every(h=>x.headers.includes(h)));
 if(!t)throw Error("matchlist_table_missing");
 const col=h=>t.headers.indexOf(h),out=[],bad={};
 const fail=k=>bad[k]=(bad[k]??0)+1;
 for(const r of t.rows){
  if(r.length<t.headers.length){fail("short_row");continue;}
  const g=/game\/stats\/(\d+)\//.exec(r.slice(col("Game")).join(" "))??/game\/stats\/(\d+)\//.exec(r.join(" "));
  const kda=/^(\d{1,2})\/(\d{1,2})\/(\d{1,2})$/.exec(text(r[col("KDA")]).replace(/\s/g,""));
  if(!g){fail("game_id");continue;}if(!kda){fail("kda");continue;}
  const result=text(r[col("Result")]),date=text(r[col("Date")]??"");
  out.push({gameId:Number(g[1]),date:/^\d{4}-\d{2}-\d{2}$/.test(date)?date:null,champion:text(r[col("Champion")])||null,result:/^(win|victory)$/i.test(result)?"win":/^(loss|defeat|lose)$/i.test(result)?"loss":null,
   kills:Number(kda[1]),deaths:Number(kda[2]),assists:Number(kda[3]),csm:col("CSM")>=0&&Number.isFinite(Number(text(r[col("CSM")])))?Number(text(r[col("CSM")])):null,
   duration:col("Duration")>=0?text(r[col("Duration")]):null,tournament:col("Tournament")>=0?text(r[col("Tournament")]):null});
 }
 return {rows:out,rejected:bad};
}

async function collect({season=SEASON,players=[],seedTop=10,client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),maxPages=16}={}){
 const report={kind:"golgg_lol_collection_v1",source:ORIGIN,permission:"owner-reported full permission 2026-12-07",season:SEASON,requests:0,stopped:null,players:[],rows:0,failures:{}};
 const get=async path=>{
  if(report.requests>=maxPages||report.stopped)return null;
  if(report.requests)await pause(5000);
  report.requests++;
  const r=await client(ORIGIN+path,{headers:{"User-Agent":UA,Accept:"text/html"},signal:AbortSignal.timeout(45000)});
  const b=Buffer.from(await r.arrayBuffer());
  if([401,403,429].includes(r.status)){report.stopped="http_"+r.status;return null;}
  if(r.status!==200){report.failures["http_"+r.status]=(report.failures["http_"+r.status]??0)+1;return null;}
  return {path,observedAt:now().toISOString(),digest:sha(b),html:b.toString("utf8")};
 };
 const list=await get("/players/list/season-"+SEASON+"/split-ALL/tournament-ALL/");if(!list)return {report,docs:[]};
 let index;try{index=playerIndex(list.html);}catch(e){report.failures[e.message]=1;return {report,docs:[]};}
 report.indexed=index.size;
 // Requested players are matched by exact normalized name only; unmatched names are reported, never guessed.
 const wanted=[];
 for(const p of players){const hit=index.get(norm(p));if(hit)wanted.push(hit);else report.failures.name_not_indexed=(report.failures.name_not_indexed??0)+1;}
 if(!players.length)wanted.push(...[...index.values()].filter(x=>x.games).sort((a,b)=>b.games-a.games).slice(0,seedTop));
 const docs=[];
 for(const p of wanted){
  const pg=await get("/players/player-matchlist/"+p.playerId+"/season-"+SEASON+"/split-ALL/tournament-ALL/");if(!pg)continue;
  try{const {rows,rejected}=matchRows(pg.html);
   docs.push({kind:"golgg_lol_player_matchlist_v1",source:ORIGIN,sourceUrl:ORIGIN+pg.path,observedAt:pg.observedAt,responseSha256:pg.digest,playerId:p.playerId,player:p.name,season:SEASON,rows,rejected});
   report.players.push({playerId:p.playerId,rows:rows.length,rejected});report.rows+=rows.length;}
  catch(e){const k=/^[a-z_]+$/.test(e.message)?e.message:"page_parse";report.failures[k]=(report.failures[k]??0)+1;}
 }
 return {report,docs};
}
// Bounded-concurrency R2 reads. Done markers grow with every run (5,500+ history and 3,000+ full-stats
// markers by Dec 21) and serial reads pushed the job past its 40-minute limit; gol.gg requests stay serial.
async function readMany(a,keys,limit=16){
 const out=new Array(keys.length);let next=0;
 const worker=async()=>{while(next<keys.length){const i=next++;out[i]=await a.read(keys[i],{missingOk:true});}};
 await Promise.all(Array.from({length:Math.min(limit,keys.length)},worker));
 return out;
}
const CHUNK=64;
// gol.gg names a season after its year: S16 is 2026, S17 is 2027.
const seasonsNow=t=>{const y=new Date(t).getUTCFullYear()-2010;return ["S"+y,"S"+(y-1)];};
const seasonsBack=(t,oldest)=>{const out=[];for(let y=new Date(t).getUTCFullYear()-2010;y>=oldest;y--)out.push("S"+y);return out;};
// The backfill below freezes a season's player list and every player's match list on first sight, which is only right once a
// season is over. Seasons still gaining games (this year's and last year's) also get append-only lists: each one names every
// listed player and the newest archived match list of the players whose game count changed since the backfill.
const runningPrefix=season=>BASE+"/history/"+season+"-running/";
async function runningList(a,season){
 const last=await require("./collect-vlr-valorant.cjs").nextIndex(a,runningPrefix(season))-1;if(!last)return {last:0,players:[]};
 return {last,players:JSON.parse((await a.read(runningPrefix(season)+last+".json")).toString()).players};
}
const legacyPlayers=async(a,season)=>{const m=await a.read(BASE+"/history/"+season+"-players.json",{missingOk:true});return m?JSON.parse(m.toString()).players??[]:null;};
// Players of a season for readers, most games first: {playerId,name,games,key}. Without a key the backfill's done marker names
// the document. null when the season was never listed.
async function seasonPlayers(a,season){
 const legacy=await legacyPlayers(a,season),{last,players}=await runningList(a,season);if(!legacy&&!last)return null;
 const out=new Map((legacy??[]).filter(p=>Number.isSafeInteger(p.playerId)).map(p=>[p.playerId,p]));for(const p of players)out.set(p.playerId,p);
 return [...out.values()].sort((x,y)=>(y.games??0)-(x.games??0));
}
async function refresh(a,{client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),maxRequests=60,seasons=seasonsNow(now().getTime())}={}){
 const report={kind:"golgg_lol_running_season_v1",source:ORIGIN,requests:0,stopped:null,seasons:[],playersArchived:0,rows:0,failures:{}};
 const fail=k=>report.failures[k]=(report.failures[k]??0)+1;let down=0;
 const get=async path=>{
  if(report.requests>=maxRequests||report.stopped)return null;
  if(report.requests)await pause(5000);report.requests++;
  let r,b;try{r=await client(ORIGIN+path,{headers:{"User-Agent":UA,Accept:"text/html"},signal:AbortSignal.timeout(45000)});b=Buffer.from(await r.arrayBuffer());}
  catch{fail("network");if(++down>=3)report.stopped="network";return null;}
  if([401,403,429].includes(r.status)){report.stopped="http_"+r.status;return null;}
  if(r.status!==200){fail("http_"+r.status);if(++down>=3)report.stopped="http_"+r.status;return null;}
  down=0;return {path,observedAt:now().toISOString(),digest:sha(b),html:b.toString("utf8")};
 };
 for(const season of seasons){
  const pg=await get("/players/list/season-"+season+"/split-ALL/tournament-ALL/");if(!pg)continue;
  let listed;try{listed=playerRows(pg.html);}catch{fail("player_table_missing");continue;}
  const prev=await runningList(a,season),known=new Map(prev.players.map(p=>[p.playerId,p])),legacy=new Map((await legacyPlayers(a,season)??[]).map(p=>[p.playerId,p.games]));
  // Players missing from today's list keep their last entry.
  const players=new Map(known);
  for(const p of listed){const k=known.get(p.playerId);players.set(p.playerId,{...p,...(k?.key?{key:k.key,archivedGames:k.archivedGames}:{})});}
  const have=p=>p.key?p.archivedGames:legacy.get(p.playerId)??0,due=[...new Set(listed.map(p=>p.playerId))].map(id=>players.get(id)).filter(p=>p.games&&p.games!==have(p)).sort((x,y)=>y.games-x.games);
  const s={season,listed:players.size,changed:due.length,archived:0};report.seasons.push(s);
  for(const p of due){
   const m=await get("/players/player-matchlist/"+p.playerId+"/season-"+season+"/split-ALL/tournament-ALL/");if(!m){if(report.stopped||report.requests>=maxRequests)break;continue;}
   try{const {rows,rejected}=matchRows(m.html);if(!rows.length)throw Error("matchlist_empty");
    [p.key]=await archive(a,[{kind:"golgg_lol_player_matchlist_v1",source:ORIGIN,sourceUrl:ORIGIN+m.path,observedAt:m.observedAt,responseSha256:m.digest,playerId:p.playerId,player:p.name,season,rows,rejected}]);
    p.archivedGames=p.games;s.archived++;report.playersArchived++;report.rows+=rows.length;
   }catch(e){fail(/^[a-z_]+$/.test(e.message)?e.message:"page_parse");}
  }
  if(s.archived)await immutable(a,runningPrefix(season)+(prev.last+1)+".json",Buffer.from(JSON.stringify({kind:"golgg_lol_running_season_list_v1",season,listedAt:pg.observedAt,sourceDigest:pg.digest,players:[...players.values()]})+"\n"));
 }
 return report;
}
// Historical backfill with checkpoints: one immutable player manifest per season, one immutable marker per
// season and player. Finished partitions are never downloaded again.
const HISTORY_SEASONS=["S16","S15","S14","S13","S12","S11"];
async function historical(a,{client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),maxRequests=100,seasons=HISTORY_SEASONS}={}){
 const report={kind:"golgg_lol_history_v1",source:ORIGIN,requests:0,stopped:null,seasons:[],playersArchived:0,playersAlreadyDone:0,rows:0,failures:{}};
 const fail=k=>report.failures[k]=(report.failures[k]??0)+1;
 const get=async path=>{
  if(report.requests>=maxRequests||report.stopped)return null;
  if(report.requests)await pause(5000);report.requests++;
  const r=await client(ORIGIN+path,{headers:{"User-Agent":UA,Accept:"text/html"},signal:AbortSignal.timeout(45000)});
  const b=Buffer.from(await r.arrayBuffer());
  if([401,403,429].includes(r.status)){report.stopped="http_"+r.status;return null;}
  if(r.status!==200){fail("http_"+r.status);return null;}
  return {path,observedAt:now().toISOString(),digest:sha(b),html:b.toString("utf8")};
 };
 for(const season of seasons){
  if(report.stopped||report.requests>=maxRequests)break;
  const mkey=BASE+"/history/"+season+"-players.json";let players;
  const m=await a.read(mkey,{missingOk:true});
  if(m)players=JSON.parse(m.toString()).players;
  else{const pg=await get("/players/list/season-"+season+"/split-ALL/tournament-ALL/");if(!pg)break;
   try{players=[...playerIndex(pg.html).values()].sort((x,y)=>(y.games??0)-(x.games??0)).map(x=>({playerId:x.playerId,name:x.name,games:x.games}));}catch{fail("player_table_missing");continue;}
   await immutable(a,mkey,Buffer.from(JSON.stringify({kind:"golgg_lol_season_players_v1",season,listedAt:now().toISOString(),sourceDigest:pg.digest,players})+"\n"));}
  const s={season,players:players.length,archived:0,alreadyDone:0};report.seasons.push(s);
  for(let c=0;c<players.length;c+=CHUNK){
   if(report.stopped||report.requests>=maxRequests)break;
   const chunk=players.slice(c,c+CHUNK),marks=await readMany(a,chunk.map(p=>BASE+"/history/done/"+season+"/"+p.playerId+".json"));
  for(const [j,p] of chunk.entries()){
   if(report.stopped||report.requests>=maxRequests)break;
   const done=BASE+"/history/done/"+season+"/"+p.playerId+".json";
   if(marks[j]){s.alreadyDone++;report.playersAlreadyDone++;continue;}
   const pg=await get("/players/player-matchlist/"+p.playerId+"/season-"+season+"/split-ALL/tournament-ALL/");if(!pg)continue;
   try{const {rows,rejected}=matchRows(pg.html);
    const [key]=await archive(a,[{kind:"golgg_lol_player_matchlist_v1",source:ORIGIN,sourceUrl:ORIGIN+pg.path,observedAt:pg.observedAt,responseSha256:pg.digest,playerId:p.playerId,player:p.name,season,rows,rejected}]);
    await immutable(a,done,Buffer.from(JSON.stringify({season,playerId:p.playerId,key,rows:rows.length})+"\n"));
    s.archived++;report.playersArchived++;report.rows+=rows.length;
   }catch(e){
    // A player with no games that season has no match table; mark done so it is not refetched.
    if(e.message==="matchlist_table_missing"){await immutable(a,done,Buffer.from(JSON.stringify({season,playerId:p.playerId,key:null,rows:0})+"\n"));s.archived++;}
    else fail(/^[a-z_]+$/.test(e.message)?e.message:"page_parse");}
  }
  }
 }
 return report;
}

// Per-game full statistics: one stat per row, one column per player (10 per game).
const FULL={"Role":"role","Level":"level","Kills":"kills","Deaths":"deaths","Assists":"assists","CS":"cs","CSM":"csm","Golds":"gold","GPM":"gpm","GOLD%":"goldShare",
 "Vision Score":"visionScore","Wards placed":"wardsPlaced","Wards destroyed":"wardsDestroyed","VSPM":"vspm","Total damage to Champion":"damageToChampions","DPM":"dpm","DMG%":"damageShare",
 "KP%":"killParticipation","Solo kills":"soloKills","GD@15":"gd15","CSD@15":"csd15","XPD@15":"xpd15","LVLD@15":"lvld15","Damage dealt to turrets":"turretDamage"};
function fullStats(html,gameId,nameIndex=null){
 const t=[...html.matchAll(/<table[\s\S]*?<\/table>/gi)].map(x=>x[0]).find(x=>/>\s*Golds\s*</.test(x)&&/>\s*Kills\s*</.test(x));
 if(!t)throw Error("fullstats_table_missing");
 const rows=[...t.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(r=>[...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c=>c[1]));
 const playerRow=rows.find(r=>text(r[0])==="Player");if(!playerRow)throw Error("player_row_missing");
 // Player cells may be linked (id from the link) or plain text (id from the season player index by exact
 // normalized name; unmatched names keep the text with a null id and are flagged).
 const cols=playerRow.slice(1).map(c=>{const m=/player-stats\/(\d+)\//.exec(c),name=text(c)||null;
  if(m)return {playerId:Number(m[1]),player:name,identity:"link"};
  const hit=name&&nameIndex?nameIndex.get(norm(name)):null;return {playerId:hit??null,player:name,identity:hit?"season_name_index":"name_unmatched"};});
 if(cols.length!==10||cols.some(c=>!c.player))throw Error("player_columns_invalid_"+cols.length);
 const out=cols.map((c,i)=>({gameId,playerId:c.playerId,player:c.player,identity:c.identity,side:i<5?"blue":"red"}));
 for(const r of rows){const key=FULL[text(r[0])];if(!key)continue;
  r.slice(1,11).forEach((c,i)=>{const v=text(c).replace(/%$/,"");out[i][key]=key==="role"?v||null:(v===""||v==="-"?null:Number.isFinite(Number(v))?Number(v):null);});}
 for(const p of out)if(!Number.isSafeInteger(p.kills)||!Number.isSafeInteger(p.deaths)||!Number.isSafeInteger(p.assists))throw Error("kda_missing");
 return out;
}
// Game ids come from archived player match lists (R2 reads only); each game page is fetched once.
async function fullStatsBackfill(a,{seasons,client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),maxRequests=60,maxPlayersScanned=400}={}){
 seasons??=seasonsNow(now().getTime());
 const report={kind:"golgg_lol_fullstats_v1",source:ORIGIN,seasons:[],requests:0,stopped:null,playersScanned:0,gamesSeen:0,gamesArchived:0,gamesAlreadyDone:0,playerGames:0,failures:{}};
 const fail=k=>report.failures[k]=(report.failures[k]??0)+1;
 const ids=new Set(),nameIndex=new Map();
 for(const season of seasons){const players=await seasonPlayers(a,season);if(!players)continue;report.seasons.push(season);
  for(const p of players)if(p.name&&!nameIndex.has(norm(p.name)))nameIndex.set(norm(p.name),p.playerId);
  const scan=players.slice(0,maxPlayersScanned),marks=await readMany(a,scan.filter(p=>!p.key).map(p=>BASE+"/history/done/"+season+"/"+p.playerId+".json"));
  const docs=await readMany(a,[...scan.map(p=>p.key),...marks.map(d=>d?JSON.parse(d.toString()).key:null)].filter(Boolean));
  for(const doc of docs){if(!doc)continue;report.playersScanned++;
   for(const r of JSON.parse(doc.toString()).rows??[])if(Number.isSafeInteger(r.gameId))ids.add(r.gameId);}
 }
 if(!report.seasons.length){report.status="season_manifest_missing";return report;}
 report.gamesSeen=ids.size;
 const get=async path=>{if(report.requests>=maxRequests||report.stopped)return null;if(report.requests)await pause(5000);report.requests++;
  const r=await client(ORIGIN+path,{headers:{"User-Agent":UA,Accept:"text/html"},signal:AbortSignal.timeout(45000)});const b=Buffer.from(await r.arrayBuffer());
  if([401,403,429].includes(r.status)){report.stopped="http_"+r.status;return null;}if(r.status!==200){fail("http_"+r.status);return null;}
  return {path,observedAt:now().toISOString(),digest:sha(b),html:b.toString("utf8")};};
 const order=[...ids].sort((x,y)=>y-x);
 for(let c=0;c<order.length;c+=CHUNK){
  if(report.stopped||report.requests>=maxRequests)break;
  const chunk=order.slice(c,c+CHUNK),marks=await readMany(a,chunk.map(id=>BASE+"/fullstats/done/"+id+".json"));
 for(const [j,id] of chunk.entries()){
  if(report.stopped||report.requests>=maxRequests)break;
  const done=BASE+"/fullstats/done/"+id+".json";if(marks[j]){report.gamesAlreadyDone++;continue;}
  const pg=await get("/game/stats/"+id+"/page-fullstats/");if(!pg)continue;
  try{const players=fullStats(pg.html,id,nameIndex);report.unmatchedNames=(report.unmatchedNames??0)+players.filter(p=>p.identity==="name_unmatched").length;
   const doc={kind:"golgg_lol_game_fullstats_v1",source:ORIGIN,sourceUrl:ORIGIN+pg.path,observedAt:pg.observedAt,responseSha256:pg.digest,gameId:id,players};
   const bytes=Buffer.from(JSON.stringify(doc)+"\n"),key=BASE+"/fullstats/"+pg.observedAt.slice(0,10)+"/"+id+"-"+sha(bytes).slice(0,16)+".json";
   await immutable(a,key,bytes);await immutable(a,done,Buffer.from(JSON.stringify({gameId:id,key,players:players.length})+"\n"));
   report.gamesArchived++;report.playerGames+=players.length;
  }catch(e){fail(/^[a-z0-9_]+$/.test(e.message)?e.message:"page_parse");}
 }
 }
 return report;
}
async function archive(a,docs){
 const keys=[];
 for(const d of docs){const bytes=Buffer.from(JSON.stringify(d)+"\n"),digest=sha(bytes);
  const key=BASE+"/"+d.observedAt.slice(0,10)+"/"+d.playerId+"-"+digest.slice(0,16)+".json";await immutable(a,key,bytes);keys.push(key);}
 return keys;
}
if(require.main===module&&process.argv.includes("--fullstats")){fullStatsBackfill(archiveFrom(process.env),{maxRequests:Number(process.env.GOLGG_FULLSTATS_MAX)||60}).then(r=>{console.log(JSON.stringify(r));if(r.stopped)process.exitCode=1;}).catch(e=>{console.error(JSON.stringify({status:"fullstats_failed",reason:String(e?.message||"error").slice(0,80)}));process.exitCode=1;});}
else if(require.main===module&&process.argv.includes("--history")){(async()=>{
 // Running seasons first, then older history, together at most 100 pages a run. A refusal ends both.
 const a=archiveFrom(process.env),x=await refresh(a);console.log(JSON.stringify(x));if(x.stopped){process.exitCode=1;return;}
 const r=await historical(a,{maxRequests:100-x.requests});console.log(JSON.stringify(r));if(r.stopped)process.exitCode=1;
})().catch(e=>{console.error(JSON.stringify({status:"history_failed",reason:String(e?.message||"error").slice(0,80)}));process.exitCode=1;});}
else if(require.main===module)(async()=>{
 const players=(process.env.GOLGG_PLAYERS||"").split(",").map(s=>s.trim()).filter(Boolean);
 const {report,docs}=await collect({players});
 if(docs.length)report.archived=(await archive(archiveFrom(process.env),docs)).length;
 console.log(JSON.stringify(report));
 if(report.stopped||!report.rows)process.exitCode=1;
})().catch(e=>{console.error(JSON.stringify({status:"golgg_collection_failed",reason:String(e?.message||"error").slice(0,80)}));process.exitCode=1;});
module.exports={refresh,seasonPlayers,seasonsNow,seasonsBack,UA,collect,archive,playerIndex,matchRows,norm,historical,fullStats,fullStatsBackfill,readMany};
