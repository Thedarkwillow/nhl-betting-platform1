"use strict";
// BreakingPoint (breakingpoint.gg) COD per-map player statistics. Owner-reported full permission (2026-12-07).
// Upcoming match pages embed each rostered player's last five matches per map (history); completed match pages
// embed the same for the match just played (results for grading). Rows are normalized and archived immutably with
// URL, observation clock and response digest. Courtesy limits: identifying user agent, 3 s between pages,
// bounded pages per run, stop on 401/403/429.
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const ORIGIN="https://www.breakingpoint.gg";
const UA="nhl-betting-platform1-research/1.0 (owner-permitted statistics research; github.com/Thedarkwillow/nhl-betting-platform1)";
const BASE="morning/esports-breakingpoint-cod-v1";
const int=x=>Number.isSafeInteger(x),pos=x=>int(x)&&x>0;

function nextData(html){
 const m=/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
 if(!m)throw Error("next_data_missing");
 return JSON.parse(m[1]);
}
const queries=d=>d?.props?.pageProps?.trpcState?.json?.queries??[];
const query=(d,name)=>queries(d).find(q=>JSON.stringify(q.queryKey).includes(name))?.state?.data;
const unwrap=x=>x&&!Array.isArray(x)&&Array.isArray(x.data)?x.data:x;

function matchList(d){
 const pick=n=>{const v=unwrap(query(d,n));return Array.isArray(v)?v:[];};
 const norm=m=>({matchId:m.id,status:m.status,datetime:m.datetime,team1Id:m.team_1_id,team2Id:m.team_2_id,team1:m.team1?.name??null,team2:m.team2?.name??null,
  team1Score:m.team_1_score??null,team2Score:m.team_2_score??null,eventId:m.event_id});
 const valid=m=>int(m?.id)&&int(m.team_1_id)&&int(m.team_2_id)&&Number.isFinite(Date.parse(m.datetime));
 const seen=new Set(),out={upcoming:[],completed:[]};
 for(const [k,n] of [["upcoming","fetchUpcomingMatches"],["completed","fetchCompletedMatches"]])
  for(const m of pick(n))if(valid(m)&&!seen.has(m.id)){seen.add(m.id);out[k].push(norm(m));}
 const modes=unwrap(query(d,"fetchModes"));
 out.modes=Array.isArray(modes)?Object.fromEntries(modes.filter(x=>int(x?.id)).map(x=>[x.id,x.short_name||x.name])):{};
 return out;
}

// Per-map rows from one match page. Every row must carry match, player, team, game number, mode and counts.
function mapRows(d){
 const s=d?.props?.pageProps,m=s?.initialMatchState;
 if(!int(m?.id)||!int(m.team_1_id)||!int(m.team_2_id))throw Error("match_state_missing");
 const rows=[],keys=new Set();
 for(const r of s.playersLastFiveMatchStats??[]){
  const g=r?.games?.game_num;
  if(!pos(r?.match_id)||!pos(r.player_id)||!pos(r.team_id)||!int(g)||g<1||g>7||!int(r.mode_id)||!int(r.kills)||r.kills<0||!int(r.deaths)||r.deaths<0)continue;
  const k=r.match_id+"|"+r.player_id+"|"+g;if(keys.has(k))continue;keys.add(k);
  rows.push({matchId:r.match_id,matchDatetime:r.matches?.datetime??r.datetime??null,playerId:r.player_id,playerTag:String(r.player_tag??""),teamId:r.team_id,
   gameNum:g,modeId:r.mode_id,kills:r.kills,deaths:r.deaths,
   matchTeam1Id:r.matches?.team_1_id??null,matchTeam2Id:r.matches?.team_2_id??null,matchWinnerId:r.matches?.winner_id??null});
 }
 const picks=unwrap(query(d,"fetchGameBans"));
 const maps=Array.isArray(picks)?picks.filter(x=>int(x?.map_number)&&int(x.mode_id)).map(x=>({mapNumber:x.map_number,modeId:x.mode_id,mapId:x.map_id??null})):[];
 return {match:{matchId:m.id,status:m.status??null,datetime:m.datetime??null,completedAt:m.completed_at??null,bestOf:m.best_of??null,team1Id:m.team_1_id,team2Id:m.team_2_id,
  team1:s.team1Name??null,team2:s.team2Name??null,team1Score:m.team_1_score??null,team2Score:m.team_2_score??null,winnerId:m.winner_id??null,eventId:m.event_id??null},maps,rows};
}

async function collect({client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),maxPages=24,horizonHours=72,recentCompleted=10}={}){
 const report={kind:"breakingpoint_cod_collection_v1",source:ORIGIN,permission:"owner-reported full permission 2026-12-07",requests:0,stopped:null,pages:[],matches:0,rows:0,failures:{}};
 const get=async path=>{
  if(report.requests>=maxPages||report.stopped)return null;
  if(report.requests)await pause(3000);
  report.requests++;
  const r=await client(ORIGIN+path,{headers:{"User-Agent":UA,Accept:"text/html"},signal:AbortSignal.timeout(30000)});
  const b=Buffer.from(await r.arrayBuffer());
  if([401,403,429].includes(r.status)){report.stopped="http_"+r.status;return null;}
  if(r.status!==200){report.failures["http_"+r.status]=(report.failures["http_"+r.status]??0)+1;return null;}
  return {path,observedAt:now().toISOString(),digest:sha(b),html:b.toString("utf8")};
 };
 const list=await get("/matches");if(!list)return {report,docs:[]};
 let ml;try{ml=matchList(nextData(list.html));}catch(e){report.failures[e.message||"list_parse"]=1;return {report,docs:[]};}
 const t=now().getTime();
 const upcoming=ml.upcoming.filter(m=>{const s=Date.parse(m.datetime);return s>t&&s-t<=horizonHours*3600000;}).sort((a,b)=>Date.parse(a.datetime)-Date.parse(b.datetime));
 const completed=ml.completed.sort((a,b)=>Date.parse(b.datetime)-Date.parse(a.datetime)).slice(0,recentCompleted);
 report.listed={upcomingInHorizon:upcoming.length,completedRecent:completed.length};
 const docs=[];
 // Completed first: they settle frozen forecasts.
 for(const [role,m] of [...completed.map(m=>["result",m]),...upcoming.map(m=>["history",m])]){
  const p=await get("/match/"+m.matchId);if(!p)continue;
  try{
   const x=mapRows(nextData(p.html));
   if(x.match.matchId!==m.matchId)throw Error("match_id_mismatch");
   docs.push({kind:"breakingpoint_cod_match_page_v1",role,source:ORIGIN,sourceUrl:ORIGIN+p.path,observedAt:p.observedAt,responseSha256:p.digest,modes:ml.modes,...x});
   report.pages.push({matchId:m.matchId,role,rows:x.rows.length,ownMatchRows:x.rows.filter(r=>r.matchId===m.matchId).length,maps:x.maps.length});
   report.matches++;report.rows+=x.rows.length;
  }catch(e){const k=/^[a-z_]+$/.test(e.message)?e.message:"page_parse";report.failures[k]=(report.failures[k]??0)+1;}
 }
 return {report,docs};
}

// Per-game rows from matches.fetchMatchPageMatch: the match's own maps, modes, results and per-player statistics.
const OBJECTIVE_KEYS=["hill_time","plant_count","defuse_count","snd_rounds","flag_caps","flag_returns","flag_steals","overloads","dunk_count","block_count","snipe_count","data_count"];
function matchGames(m,slug="cod"){
 if(!int(m?.id)||!Array.isArray(m.games))throw Error("match_payload_missing");
 const games=[],players=[];
 for(const g of m.games){
  if(!int(g?.game_num)||g.game_num<1||g.game_num>9||!int(g.mode_id))continue;
  games.push({matchId:m.id,gameNum:g.game_num,mapId:g.map_id??null,map:g.maps?.name??null,modeId:g.mode_id,mode:g.modes?.name??null,winnerId:g.winner_id??null,
   team1Id:g.team_1_id??m.team_1_id,team2Id:g.team_2_id??m.team_2_id,team1Score:g.team_1_score??null,team2Score:g.team_2_score??null,
   durationSeconds:int(g.gametime_min)&&int(g.gametime_sec)?g.gametime_min*60+g.gametime_sec:null});
  for(const p of g.player_stats??[]){
   // CS2 records carry no numeric player id; identity is then the player tag within the team (flagged).
   const tagOnly=!pos(p?.player_id)&&slug==="cs2"&&typeof p?.player_tag==="string"&&p.player_tag.trim().length>0;
   if((!pos(p?.player_id)&&!tagOnly)||!pos(p.team_id)||!int(p.kills)||p.kills<0||!int(p.deaths)||p.deaths<0)continue;
   players.push({matchId:m.id,gameNum:g.game_num,modeId:g.mode_id,mapId:g.map_id??null,playerId:tagOnly?null:p.player_id,identity:tagOnly?"tag_within_team":"provider_player_id",playerTag:String(p.player_tag??""),teamId:p.team_id,
    firstBloods:int(p.first_blood_count)?p.first_blood_count:null,firstDeaths:int(p.first_death_count)?p.first_death_count:null,
    kills:p.kills,deaths:p.deaths,assists:int(p.assists)?p.assists:null,damage:Number.isFinite(p.damage)?p.damage:null,rating:Number.isFinite(p.bp_rating)?p.bp_rating:null,
    highestStreak:int(p.highest_streak)?p.highest_streak:null,nonTradedKills:int(p.non_traded_kills)?p.non_traded_kills:null,
    objective:Object.fromEntries(OBJECTIVE_KEYS.filter(k=>Number.isFinite(p[k])).map(k=>[k,p[k]]))});
  }
 }
 // A map whose every player row has zero kills and zero deaths while the map itself has a score is a placeholder
 // (BreakingPoint CS2 pages, Dec 2026: kills/deaths/damage/ratings all 0, CS2 fields null). Never store those zeros.
 for(const g of games){const rows=players.filter(r=>r.gameNum===g.gameNum);
  const scored=(g.team1Score??0)+(g.team2Score??0)>0;
  if(rows.length&&scored&&rows.every(r=>r.kills===0&&r.deaths===0)){g.playerStatsStatus="not_populated_by_source";for(const r of rows)players.splice(players.indexOf(r),1);}
  else g.playerStatsStatus=rows.length?"populated":"absent";}
 const seen=new Set();for(const r of players){const k=r.matchId+"|"+r.gameNum+"|"+(r.playerId??r.teamId+":"+r.playerTag.toLowerCase());if(seen.has(k))throw Error("duplicate_player_game");seen.add(k);}
 return {match:{matchId:m.id,slug,status:m.status??null,datetime:m.datetime??null,completedAt:m.completed_at??null,bestOf:m.best_of??null,eventId:m.event_id??null,
  team1Id:m.team_1_id,team2Id:m.team_2_id,team1Score:m.team_1_score??null,team2Score:m.team_2_score??null,winnerId:m.winner_id??null},games,players};
}
// CS2 (incremental): the site's completed list holds recent matches only, so each run archives any not yet done.
async function cs2(a,{client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),maxRequests=30}={}){
 const report={kind:"breakingpoint_cs2_collection_v1",source:ORIGIN,requests:0,stopped:null,listed:0,matchesArchived:0,matchesAlreadyDone:0,games:0,playerGames:0,failures:{}};
 const fail=k=>report.failures[k]=(report.failures[k]??0)+1;
 const get=async path=>{if(report.requests>=maxRequests||report.stopped)return null;if(report.requests)await pause(3000);report.requests++;
  const r=await client(ORIGIN+path,{headers:{"User-Agent":UA,Accept:"application/json"},signal:AbortSignal.timeout(30000)});const b=Buffer.from(await r.arrayBuffer());
  if([401,403,429].includes(r.status)){report.stopped="http_"+r.status;return null;}if(r.status!==200){fail("http_"+r.status);return null;}
  return {path,observedAt:now().toISOString(),digest:sha(b),text:b.toString("utf8")};};
 const l=await get("/api/trpc/cached.matches.fetchCompletedMatches?input="+encodeURIComponent(JSON.stringify({json:{seeOnlyCDL:false,slug:"cs2"}})));if(!l)return report;
 let list;try{const d=JSON.parse(l.text)?.result?.data?.json;list=(Array.isArray(d)?d:d?.data??[]).filter(x=>Number.isSafeInteger(x?.id));}catch{fail("list_parse");return report;}
 report.listed=list.length;
 for(const x of list){
  const done=BASE.replace("cod","cs2")+"/done/"+x.id+".json";
  if(await a.read(done,{missingOk:true})){report.matchesAlreadyDone++;continue;}
  const path="/api/trpc/matches.fetchMatchPageMatch?input="+encodeURIComponent(JSON.stringify({json:{matchId:x.id,slug:"cs2"}}));
  const p=await get(path);if(!p)continue;
  try{const m=JSON.parse(p.text)?.result?.data?.json,g=matchGames(m,"cs2");if(g.match.matchId!==x.id)throw Error("match_id_mismatch");
   const doc={kind:"breakingpoint_cs2_match_games_v1",source:ORIGIN,sourceUrl:ORIGIN+path,observedAt:p.observedAt,responseSha256:p.digest,team1:m.team1?.name??null,team2:m.team2?.name??null,...g};
   const bytes=Buffer.from(JSON.stringify(doc)+"\n"),key=BASE.replace("cod","cs2")+"/"+p.observedAt.slice(0,10)+"/"+x.id+"-"+sha(bytes).slice(0,16)+".json";
   await immutable(a,key,bytes);await immutable(a,done,Buffer.from(JSON.stringify({matchId:x.id,key,games:g.games.length,playerGames:g.players.length})+"\n"));
   report.matchesArchived++;report.games+=g.games.length;report.playerGames+=g.players.length;
  }catch(e){fail(/^[a-z_]+$/.test(e.message)?e.message:"payload_parse");}
 }
 return report;
}
// Latest list of completed matches of a season that is still being played ({last: list number, 0 when none}).
const runningPrefix=(seasonId,scope)=>BASE+"/history/season-"+seasonId+scope+"-running/";
async function runningIds(a,prefix){
 const last=await require("./collect-vlr-valorant.cjs").nextIndex(a,prefix)-1;if(!last)return {last:0,ids:[]};
 return {last,ids:(JSON.parse((await a.read(prefix+last+".json")).toString()).matchIds??[]).filter(Number.isSafeInteger)};
}
// Historical backfill with checkpoints. Finished seasons get an immutable manifest of completed match ids after
// one full listing; archived matches get an immutable marker. Neither is ever downloaded again.
async function historical(a,{client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),maxRequests=100,cdlOnly=true}={}){
 const report={kind:"breakingpoint_cod_history_v1",source:ORIGIN,requests:0,statusValues:{},stopped:null,seasons:[],matchesArchived:0,matchesAlreadyDone:0,games:0,playerGames:0,failures:{}};
 const fail=k=>report.failures[k]=(report.failures[k]??0)+1;
 const get=async(path,accept="text/html")=>{
  if(report.requests>=maxRequests||report.stopped)return null;
  if(report.requests)await pause(3000);report.requests++;
  const r=await client(ORIGIN+path,{headers:{"User-Agent":UA,Accept:accept},signal:AbortSignal.timeout(30000)});
  const b=Buffer.from(await r.arrayBuffer());
  if([401,403,429].includes(r.status)){report.stopped="http_"+r.status;return null;}
  if(r.status!==200){fail("http_"+r.status);return null;}
  return {path,observedAt:now().toISOString(),digest:sha(b),text:b.toString("utf8")};
 };
 const page=await get("/matches");if(!page)return report;
 let d;try{d=nextData(page.text);}catch{fail("list_parse");return report;}
 const template=queries(d).find(x=>JSON.stringify(x.queryKey).includes("fetchMatchesPage"))?.queryKey?.[1]?.input;
 if(!template){fail("paging_template_missing");return report;}
 const modes=matchList(d).modes,t=now().getTime();
 const seasons=(d.props.pageProps.allSeasons??[]).filter(x=>Number.isSafeInteger(x?.id)&&x.league_id===1).sort((x,y)=>y.id-x.id);
 for(const season of seasons){
  if(report.stopped||report.requests>=maxRequests)break;
  const finished=season.end_date&&Date.parse(season.end_date)<t;
  const mkey=BASE+"/history/season-"+season.id+(cdlOnly?"-cdl":"-all")+"-manifest-v2.json";
  let ids=null,listed=false;const m=await a.read(mkey,{missingOk:true});
  if(m){ids=JSON.parse(m.toString()).matchIds;}
  else{
   ids=[];let cursor=null,complete=false;
   for(let i=0;i<60;i++){
    const input={...template,seasonId:season.id,status:"completed",cdlOnly,...(cursor?{cursor}:{})};
    const r=await get("/api/trpc/matches.fetchMatchesPage?input="+encodeURIComponent(JSON.stringify({json:input})),"application/json");if(!r)break;
    let data;try{data=JSON.parse(r.text)?.result?.data?.json;}catch{fail("paging_parse");break;}
    // A match counts as completed when it has a completion clock or a winner; status words vary by season.
    for(const x of data?.data??[]){report.statusValues[x?.status]=(report.statusValues[x?.status]??0)+1;if(Number.isSafeInteger(x?.id)&&(x.completed_at||Number.isSafeInteger(x.winner_id))&&!ids.includes(x.id))ids.push(x.id);}
    if(!data?.nextCursor){complete=true;break;}cursor=data.nextCursor;
   }
   listed=true;
   if(complete&&finished&&ids.length)await immutable(a,mkey,Buffer.from(JSON.stringify({kind:"breakingpoint_cod_season_manifest_v1",seasonId:season.id,cdlOnly,listedAt:now().toISOString(),matchIds:ids})+"\n"));
   // A season still being played has no finished manifest. Its completed matches go on an append-only list, so readers
   // see them without a request; a new list is written only when a match is missing from the last one.
   if(complete&&!finished&&ids.length){const prefix=runningPrefix(season.id,cdlOnly?"-cdl":"-all"),known=await runningIds(a,prefix),fresh=ids.filter(id=>!known.ids.includes(id));
    if(fresh.length){await immutable(a,prefix+(known.last+1)+".json",Buffer.from(JSON.stringify({kind:"breakingpoint_cod_running_season_list_v1",seasonId:season.id,cdlOnly,listedAt:now().toISOString(),matchIds:[...known.ids,...fresh]})+"\n"));report.runningSeasonAdded=fresh.length;}}
   if(!complete){report.seasons.push({seasonId:season.id,listed:ids.length,complete:false});break;}
  }
  const s={seasonId:season.id,title:season.title?.name_short??null,matches:ids.length,listedThisRun:listed,archived:0,alreadyDone:0};report.seasons.push(s);
  for(const id of ids){
   if(report.stopped||report.requests>=maxRequests)break;
   // v2 checkpoints: v1 markers point at page snapshots without the match's own results.
   const done=BASE+"/history/done-v2/"+id+".json";
   if(await a.read(done,{missingOk:true})){s.alreadyDone++;report.matchesAlreadyDone++;continue;}
   const path="/api/trpc/matches.fetchMatchPageMatch?input="+encodeURIComponent(JSON.stringify({json:{matchId:id,slug:"cod"}}));
   const p=await get(path,"application/json");if(!p)continue;
   try{const m=JSON.parse(p.text)?.result?.data?.json,x=matchGames(m);if(x.match.matchId!==id)throw Error("match_id_mismatch");
    const doc={kind:"breakingpoint_cod_match_games_v1",role:"history",source:ORIGIN,sourceUrl:ORIGIN+path,observedAt:p.observedAt,responseSha256:p.digest,seasonId:season.id,modes,...x};
    const [key]=await archive(a,[doc]);
    await immutable(a,done,Buffer.from(JSON.stringify({matchId:id,seasonId:season.id,key,games:x.games.length,playerGames:x.players.length})+"\n"));
    s.archived++;report.matchesArchived++;report.games+=x.games.length;report.playerGames+=x.players.length;
   }catch(e){fail(/^[a-z_]+$/.test(e.message)?e.message:"payload_parse");}
  }
 }
 return report;
}

async function archive(a,docs){
 const keys=[];
 for(const d of docs){
  const bytes=Buffer.from(JSON.stringify(d)+"\n"),digest=sha(bytes);
  const key=BASE+"/"+d.observedAt.slice(0,10)+"/"+d.match.matchId+"-"+d.role+"-"+digest.slice(0,16)+".json";
  await immutable(a,key,bytes);keys.push(key);
 }
 return keys;
}

// Shape-only probe of the site's own tRPC paging, using the exact query input embedded in /matches.
async function probe({client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const out={kind:"breakingpoint_trpc_probe_v1",requests:0,attempts:[]};
 const get=async(path,accept="text/html")=>{if(out.requests)await pause(3000);out.requests++;const r=await client(ORIGIN+path,{headers:{"User-Agent":UA,Accept:accept},signal:AbortSignal.timeout(30000)});const b=Buffer.from(await r.arrayBuffer());return {status:r.status,type:r.headers?.get?.("content-type")??null,text:b.toString("utf8")};};
 const page=await get("/matches");const d=nextData(page.text);
 const seasons=(d.props.pageProps.allSeasons??[]).map(x=>({id:x.id,year:x.year,league:x.league_id,title:x.title?.name_short??x.title?.name??null,start:x.start_date,end:x.end_date}));
 out.seasons=seasons;
 const q=queries(d).find(x=>JSON.stringify(x.queryKey).includes("fetchMatchesPage"));
 const input=q?.queryKey?.[1]?.input;out.embeddedInputKeys=input?Object.keys(input):null;
 const past=seasons.filter(x=>x.id!==input?.seasonId).sort((a,b)=>(b.year??0)-(a.year??0))[0];
 const variants=[];
 if(input&&past){
  const i={...input,seasonId:past.id,status:"completed"};
  variants.push(["get_plain","/api/trpc/matches.fetchMatchesPage?input="+encodeURIComponent(JSON.stringify({json:i}))]);
  variants.push(["get_batch","/api/trpc/matches.fetchMatchesPage?batch=1&input="+encodeURIComponent(JSON.stringify({0:{json:i}}))]);
  variants.push(["get_cached","/api/trpc/cached.matches.fetchMatchesPage?input="+encodeURIComponent(JSON.stringify({json:i}))]);
 }
 for(const [name,path] of variants){
  const r=await get(path,"application/json");let shape=null;
  try{const j=JSON.parse(r.text);const x=Array.isArray(j)?j[0]:j;const data=x?.result?.data?.json??x?.result?.data;shape={topKeys:Object.keys(x??{}),rows:Array.isArray(data?.data)?data.data.length:null,nextCursor:data?.nextCursor?Object.keys(data.nextCursor):null,firstRowKeys:data?.data?.[0]?Object.keys(data.data[0]).slice(0,25):null,errorCode:x?.error?.json?.data?.code??x?.error?.data?.code??null};}catch{}
  out.attempts.push({name,status:r.status,type:r.type,bytes:r.text.length,shape,probedSeason:past?.id??null});
  if([401,403,429].includes(r.status))break;
 }
 return out;
}
// Procedure names referenced by the site's script bundles (names only), to find per-match statistics.
async function procedures({client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),maxScripts=40}={}){
 const out={kind:"breakingpoint_procedure_probe_v1",requests:0,scripts:0,procedures:[]};
 const get=async path=>{if(out.requests)await pause(2000);out.requests++;const r=await client(ORIGIN+path,{headers:{"User-Agent":UA},signal:AbortSignal.timeout(30000)});return r.status===200?Buffer.from(await r.arrayBuffer()).toString("utf8"):"";};
 const list=nextData(await get("/matches")),q=queries(list).find(x=>JSON.stringify(x.queryKey).includes("fetchCompletedMatches"));const id=unwrap(q?.state?.data)?.[0]?.id;
 const html=id?await get("/match/"+id):"";const srcs=[...new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/chunks\/[^"]+\.js)"/g)].map(m=>m[1]))].sort((a,b)=>(/pages\/match/.test(b)?1:0)-(/pages\/match/.test(a)?1:0)||(/pages/.test(b)?1:0)-(/pages/.test(a)?1:0)).slice(0,maxScripts);out.pageChunks=srcs.filter(x=>/pages/.test(x)).length;
 const names=new Set();
 for(const s of srcs){const js=await get(s);out.scripts++;for(const m of js.matchAll(/["'`]((?:cached\.)?[a-zA-Z]+\.(?:fetch|get|list)[A-Za-z]{2,60})["'`]/g))names.add(m[1]);
  for(const m of js.matchAll(/\.([a-zA-Z]+)\.(fetch[A-Z][A-Za-z]{2,60})\.use(?:Query|InfiniteQuery|SuspenseQuery)/g))names.add(m[1]+"."+m[2]);
  for(const m of js.matchAll(/\b([a-z][a-zA-Z]+)\.(fetch[A-Z][A-Za-z]{2,60})\b/g))if(/stat|match|game|player|map/i.test(m[1]+m[2]))names.add(m[1]+"."+m[2]);}
 out.procedures=[...names].sort();out.matchProbed=id??null;return out;
}
// Shape-only probe of the per-match procedure on an older completed match.
function shapeOf(v,d=4){if(v===null||typeof v!=="object")return typeof v;if(Array.isArray(v))return v.length?["array("+v.length+")",shapeOf(v[0],d-1)]:"array(0)";if(d<0)return "object";return Object.fromEntries(Object.keys(v).slice(0,40).map(k=>[k,shapeOf(v[k],d-1)]));}
async function matchProcProbe({client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const out={kind:"breakingpoint_match_procedure_probe_v1",requests:0,attempts:[]};
 const get=async(path,accept)=>{if(out.requests)await pause(3000);out.requests++;const r=await client(ORIGIN+path,{headers:{"User-Agent":UA,Accept:accept},signal:AbortSignal.timeout(30000)});return {status:r.status,text:Buffer.from(await r.arrayBuffer()).toString("utf8")};};
 const page=nextData((await get("/matches","text/html")).text);
 const template=queries(page).find(x=>JSON.stringify(x.queryKey).includes("fetchMatchesPage"))?.queryKey?.[1]?.input;
 const old=await get("/api/trpc/matches.fetchMatchesPage?input="+encodeURIComponent(JSON.stringify({json:{...template,seasonId:2025,status:"completed",cdlOnly:true}})),"application/json");
 const id=JSON.parse(old.text)?.result?.data?.json?.data?.[0]?.id;out.oldMatchId=id??null;if(!id)return out;
 for(const input of [{id},{matchId:id},{matchId:id,slug:"cod"},{id:String(id)},{matchId:String(id)}]){
  const r=await get("/api/trpc/matches.fetchMatchPageMatch?input="+encodeURIComponent(JSON.stringify({json:input})),"application/json");
  let data=null;try{data=JSON.parse(r.text)?.result?.data?.json;}catch{}
  let err=null;try{const j=JSON.parse(r.text);err=String(j?.error?.json?.message??j?.error?.message??"").slice(0,300);}catch{}
  out.attempts.push({inputKeys:Object.keys(input),status:r.status,bytes:r.text.length,error:err,shape:data?shapeOf(data,4):null});if(r.status===200&&data)break;
 }
 return out;
}
// CS2 on BreakingPoint: shape-only probe of the completed list and one match record.
async function cs2Probe({client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const out={kind:"breakingpoint_cs2_probe_v1",requests:0,attempts:[]};
 const get=async(path,accept)=>{if(out.requests)await pause(3000);out.requests++;const r=await client(ORIGIN+path,{headers:{"User-Agent":UA,Accept:accept},signal:AbortSignal.timeout(30000)});return {status:r.status,text:Buffer.from(await r.arrayBuffer()).toString("utf8")};};
 const errOf=t=>{try{const j=JSON.parse(t);return String(j?.error?.json?.message??"").slice(0,300)||null;}catch{return null;}};
 for(const [name,input] of [["fetchCompletedMatches",{seeOnlyCDL:false,slug:"cs2"}],["fetchUpcomingMatches",{seeOnlyCDL:false,slug:"cs2"}]]){
  const r=await get("/api/trpc/cached.matches."+name+"?input="+encodeURIComponent(JSON.stringify({json:input})),"application/json");
  let data=null;try{data=JSON.parse(r.text)?.result?.data?.json;}catch{}
  const list=Array.isArray(data)?data:Array.isArray(data?.data)?data.data:null;
  out.attempts.push({name,status:r.status,error:r.status===200?null:errOf(r.text),rows:list?.length??null,first:list?.[0]?shapeOf(list[0],2):null,dates:list?.length?[list[list.length-1]?.datetime,list[0]?.datetime]:null});
  if(name==="fetchCompletedMatches"&&list?.length){
   const id=list[0].id,m=await get("/api/trpc/matches.fetchMatchPageMatch?input="+encodeURIComponent(JSON.stringify({json:{matchId:id,slug:"cs2"}})),"application/json");
   let md=null;try{md=JSON.parse(m.text)?.result?.data?.json;}catch{}
   out.match={id,status:m.status,error:m.status===200?null:errOf(m.text),shape:md?shapeOf(md,5):null};
  }
 }
 const page=await get("/cs2/matches","text/html");out.cs2MatchesPage={status:page.status};
 if(page.status===200){try{const d=nextData(page.text);out.cs2MatchesPage.pagePropsKeys=Object.keys(d.props?.pageProps??{}).slice(0,20);out.cs2MatchesPage.seasons=(d.props?.pageProps?.allSeasons??[]).map(x=>({id:x.id,year:x.year,league:x.league_id,title:x.title?.name_short??null}));}catch{}}
 return out;
}
// CS2 inspection (numbers only, no names): field distributions in archived documents and in up to two live
// completed match pages, to find where real per-player map statistics live.
function fieldStats(rows){const out={};for(const r of rows)for(const [k,v] of Object.entries(r??{})){const o=out[k]??={n:0,missing:0,zero:0,nonzero:0,nonNumeric:0,sample:null};o.n++;
 if(v===null||v===undefined)o.missing++;else if(typeof v==="number"){if(v===0)o.zero++;else{o.nonzero++;o.sample??=v;}}else if(typeof v==="string"&&v.trim()!==""&&Number.isFinite(Number(v))){o.nonNumeric++;o.sample??="str:"+v.slice(0,8);}else if(typeof v!=="object")o.nonNumeric++;else{o.nonNumeric++;o.sample??=Array.isArray(v)?"array["+v.length+"]":"object{"+Object.keys(v).slice(0,8).join(",")+"}";}}
 for(const k of Object.keys(out))if(/tag|name|alias/i.test(k))out[k].sample=null;return out;}
async function cs2Inspect(a,{client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const out={kind:"breakingpoint_cs2_inspection_v1",archived:{docs:0,games:0,players:0,statusValues:{},gameScores:{withScores:0,without:0},players_fields:null},live:[]};
 const l=await client(ORIGIN+"/api/trpc/cached.matches.fetchCompletedMatches?input="+encodeURIComponent(JSON.stringify({json:{seeOnlyCDL:false,slug:"cs2"}})),{headers:{"User-Agent":UA,Accept:"application/json"},signal:AbortSignal.timeout(30000)});
 const d=JSON.parse(Buffer.from(await l.arrayBuffer()).toString())?.result?.data?.json;const list=(Array.isArray(d)?d:d?.data??[]).filter(x=>Number.isSafeInteger(x?.id));
 const allPlayers=[];
 for(const x of list){const mk=await a.read(BASE.replace("cod","cs2")+"/done/"+x.id+".json",{missingOk:true});if(!mk)continue;const b=await a.read(JSON.parse(mk.toString()).key,{missingOk:true});if(!b)continue;
  const doc=JSON.parse(b.toString());out.archived.docs++;out.archived.games+=doc.games.length;out.archived.players+=doc.players.length;
  out.archived.statusValues[String(doc.match?.status)]=(out.archived.statusValues[String(doc.match?.status)]??0)+1;
  for(const g of doc.games)(g.team1Score!==null&&g.team2Score!==null?out.archived.gameScores.withScores++:out.archived.gameScores.without++);allPlayers.push(...doc.players);}
 out.archived.players_fields=fieldStats(allPlayers);
 for(const x of list.slice(0,2)){await pause(3000);
  const r=await client(ORIGIN+"/api/trpc/matches.fetchMatchPageMatch?input="+encodeURIComponent(JSON.stringify({json:{matchId:x.id,slug:"cs2"}})),{headers:{"User-Agent":UA,Accept:"application/json"},signal:AbortSignal.timeout(30000)});
  const m=JSON.parse(Buffer.from(await r.arrayBuffer()).toString())?.result?.data?.json;
  const games=m?.games??[];const ps=games.flatMap(g=>g.player_stats??[]);
  out.live.push({status:r.status,matchStatus:m?.status??null,topKeys:Object.keys(m??{}).slice(0,40),gameKeys:Object.keys(games[0]??{}).slice(0,40),games:games.length,
   playerStatsRows:ps.length,player_stats_fields:fieldStats(ps),otherArrays:Object.fromEntries(Object.entries(m??{}).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,v.length])),
   gameArrays:Object.fromEntries(Object.entries(games[0]??{}).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,v.length]))});}
 return out;
}
if(require.main===module&&process.argv.includes("--cs2")){cs2(archiveFrom(process.env)).then(r=>{console.log(JSON.stringify(r));if(r.stopped)process.exitCode=1;}).catch(e=>{console.error(JSON.stringify({status:"cs2_failed",reason:String(e?.message||"error").slice(0,80)}));process.exitCode=1;});}
else if(require.main===module&&process.argv.includes("--cs2-inspect")){cs2Inspect(archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(JSON.stringify({status:"cs2_inspect_failed",reason:String(e?.message).slice(0,80)}));process.exitCode=1;});}
else if(require.main===module&&process.argv.includes("--cs2-probe")){cs2Probe().then(r=>console.log(JSON.stringify(r)));}
else if(require.main===module&&process.argv.includes("--match-proc")){matchProcProbe().then(r=>console.log(JSON.stringify(r)));}
else if(require.main===module&&process.argv.includes("--probe")){probe().then(r=>console.log(JSON.stringify(r)));}
else if(require.main===module&&process.argv.includes("--procedures")){procedures().then(r=>console.log(JSON.stringify(r)));}
else if(require.main===module&&process.argv.includes("--history")){historical(archiveFrom(process.env)).then(r=>{console.log(JSON.stringify(r));if(r.stopped)process.exitCode=1;}).catch(e=>{console.error(JSON.stringify({status:"history_failed",reason:String(e?.message||"error").slice(0,80)}));process.exitCode=1;});}
else if(require.main===module)(async()=>{
 const {report,docs}=await collect();
 if(docs.length){report.archived=(await archive(archiveFrom(process.env),docs)).length;}
 console.log(JSON.stringify(report));
 if(report.stopped||!report.matches)process.exitCode=1;
})().catch(e=>{console.error(JSON.stringify({status:"breakingpoint_collection_failed",reason:String(e?.message||"error").slice(0,80)}));process.exitCode=1;});
module.exports={runningPrefix,runningIds,collect,archive,matchList,mapRows,nextData,probe,historical,procedures,matchGames,cs2};
