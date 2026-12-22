"use strict";
// VLR.gg Valorant per-map player statistics (owner-reported permission for all esports sources, 2026-12-10).
// Completed matches are listed from /matches/results pages; each match page holds one statistics block per played map
// (plus an all-maps block, skipped) with two player tables (one per team): player id, agent, kills, deaths, assists, ACS.
// Rows are normalized into the BreakingPoint-compatible match-games shape so the published kill model can use them
// (Valorant rates are per round, like CS2). Every archived record keeps URL, observation clock and response digest.
// Courtesy: identifying agent, robots.txt disallows respected (/search, /rr/, /post/ are never requested), 3 s between
// requests, bounded requests per run, stop on 401/403/429. Logs print counts only, never names.
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const ORIGIN="https://www.vlr.gg",BASE="morning/esports-vlr-valorant-v1";
const UA="nhl-betting-platform1-research/1.0 (owner-permitted statistics research; github.com/Thedarkwillow/nhl-betting-platform1)";
const text=h=>String(h??"").replace(/<[^>]+>/g," ").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").replace(/&#0?39;/g,"'").replace(/\s+/g," ").trim();
const int=s=>/^\d+$/.test(String(s??"").trim())?Number(String(s).trim()):null;

// Completed match ids on a results page, in page order.
function resultIds(html){
 const out=[],seen=new Set();
 for(const m of html.matchAll(/<a\b[^>]*\bhref="\/(\d+)\/[a-z0-9-]+"[^>]*>/gi)){if(!/match-item/.test(m[0]))continue;const id=Number(m[1]);if(!seen.has(id)){seen.add(id);out.push(id);}}
 return out;
}
// Split an HTML string at every opening tag whose class list contains `cls`; returns the chunks after each opening.
function blocks(html,cls){
 const re=new RegExp("<div\\b[^>]*class=\"(?:[^\"]*\\s)?"+cls+"(?:\\s[^\"]*)?\"[^>]*>","gi"),idx=[];let m;
 while((m=re.exec(html)))idx.push({at:m.index,tag:m[0]});
 return idx.map((x,i)=>({tag:x.tag,html:html.slice(x.at,idx[i+1]?.at??html.length)}));
}
function attr(tag,name){const m=new RegExp("\\b"+name+"=\"([^\"]*)\"","i").exec(tag);return m?m[1]:null;}
// One player row: VLR player id, display name (kept only in the restricted archive), agent, K/D/A and ACS.
function playerRow(row){
 const id=/href="\/player\/(\d+)\//.exec(row)?.[1];
 const name=text(/class="[^"]*ovw-player-name[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(row)?.[1]);
 const agent=/class="[^"]*mod-agents[\s\S]*?<img[^>]*(?:title|alt)="([^"]+)"/.exec(row)?.[1]??null;
 const kdaCell=/class="[^"]*ovw-cell mod-kda[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(row)?.[1]??"";
 const kda=[...kdaCell.matchAll(/class="side mod-both[^"]*"[^>]*>([^<]*)</g)].map(m=>int(m[1]));
 // ACS is the first numeric both-sides value after the agent cell and before the K/D/A cell.
 const pre=row.slice(0,row.indexOf("mod-kda")>0?row.indexOf("mod-kda"):row.length);
 const both=[...pre.matchAll(/class="side mod-both[^"]*"[^>]*>([^<]*)</g)].map(m=>text(m[1]));
 const acs=both.map(int).filter(x=>x!==null).pop()??null;
 return {playerId:id?Number(id):null,name,agent,kills:kda[0]??null,deaths:kda[1]??null,assists:kda[2]??null,acs};
}
// VLR.gg's data-utc-ts attribute is US Eastern wall time, not UTC: the same element renders it 3 hours earlier as PST
// (25 of 25 match pages, 2026-12-11). Convert with the America/New_York offset in force at that time (EST or EDT).
const ET=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
function easternToUtc(wall){
 const asUtc=Date.parse(wall.replace(" ","T")+"Z");if(!Number.isFinite(asUtc))return null;
 const off=t=>{const p=Object.fromEntries(ET.formatToParts(new Date(t)).map(x=>[x.type,x.value]));return Date.UTC(+p.year,p.month-1,+p.day,+p.hour,+p.minute,+p.second)-t;};
 let t=asUtc-off(asUtc);t=asUtc-off(t);return new Date(t).toISOString().replace(".000Z","Z");
}
// Archived documents written before the clock fix carry the Eastern wall time with a "Z"; documents from the fixed
// parser record matchClock:"utc_from_eastern". Readers normalize the older ones.
function normalizeClock(d){
 if(!d?.match||String(d.matchClock??"").startsWith("utc_from_eastern")||typeof d.match.datetime!=="string")return d;
 const m=/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})Z$/.exec(d.match.datetime);if(!m)return d;
 return {...d,matchClock:"utc_from_eastern_normalized",match:{...d.match,datetime:easternToUtc(m[1]+" "+m[2])}};
}
// Per-map games and player rows from one match page. gameNum is the explicit played-map ordinal: every scored map block
// (after the all-maps block) takes the next ordinal whether or not its statistics are usable, so a missing or placeholder
// map 1 never renumbers maps 2 and 3. Such a map is kept as a game with playerStatsStatus "incomplete" or "placeholder" and
// no player rows (settlement then stays pending for any line that lists it). An unscored block before a scored one means
// the played order is uncertain: the whole page abstains (no games, orderVerified false).
function parseMatch(html,matchId){
 const utc=attr(/<div\b[^>]*data-utc-ts="[^"]+"[^>]*>/.exec(html)?.[0]??"","data-utc-ts");
 const datetime=utc&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(utc)?easternToUtc(utc):null;
 const header=/class="[^"]*match-header-vs"[\s\S]*?(?=class="[^"]*match-header-note|class="[^"]*vm-stats)/.exec(html)?.[0]??"";
 const teamIds=[...header.matchAll(/href="\/team\/(\d+)\//g)].map(m=>Number(m[1])).filter((x,i,a)=>a.indexOf(x)===i);
 const eventId=Number(/class="[^"]*match-header-event[^"]*"[^>]*href="\/event\/(\d+)\//.exec(html)?.[1]??/href="\/event\/(\d+)\/[^"]*"[^>]*class="[^"]*match-header-event/.exec(html)?.[1]??NaN);
 let games=[],players=[];const excluded={allMaps:0,noScore:0,incompleteRows:0,orderUnverified:0};let n=0,gap=false,orderVerified=true;
 const [t1,t2]=teamIds.length===2?teamIds:[null,null];
 for(const b of blocks(html,"vm-stats-game")){
  const gid=attr(b.tag,"data-game-id");if(gid==="all"){excluded.allMaps++;continue;}
  const head=/class="vm-stats-game-header"[\s\S]*?(?=class="[^"]*ovw-|class="vlr-rounds)/.exec(b.html)?.[0]??"";
  const scores=[...head.matchAll(/class="score[^"]*"[^>]*>\s*(\d+)\s*</g)].map(m=>Number(m[1]));
  const map=text(/class="map-name"[^>]*>\s*<span>([^<]*)/.exec(head)?.[1]??/class="map-name"[^>]*>([\s\S]*?)<\/div>/.exec(head)?.[1]);
  if(scores.length!==2||scores[0]+scores[1]<=0){excluded.noScore++;gap=true;continue;}
  if(gap)orderVerified=false;
  n++;const game={matchId,gameNum:n,vlrGameId:gid&&/^\d+$/.test(gid)?Number(gid):null,map:map||null,modeId:map||null,team1Id:t1,team2Id:t2,team1Score:scores[0],team2Score:scores[1],playerStatsStatus:"populated"};
  const tables=blocks(b.html,"ovw-table");
  const rows=tables.length<2?null:tables.slice(0,2).map(t=>blocks(t.html,"ovw-row").filter(r=>!/mod-head/.test(r.tag)).map(r=>playerRow(r.html)));
  const ok=rows&&rows.every(r=>r.length===5&&r.every(p=>p.playerId&&[p.kills,p.deaths,p.assists].every(Number.isSafeInteger)));
  // A map whose ten rows are all zero kills and zero deaths while it has a score is a placeholder: never stored as stats.
  if(!ok){excluded.incompleteRows++;games.push({...game,playerStatsStatus:"incomplete"});continue;}
  if(rows.flat().every(p=>p.kills===0&&p.deaths===0)){excluded.incompleteRows++;games.push({...game,playerStatsStatus:"placeholder"});continue;}
  games.push(game);
  rows.forEach((list,side)=>{for(const p of list)players.push({matchId,gameNum:n,teamId:side===0?t1:t2,playerId:p.playerId,playerTag:p.name,identity:"provider_player_id",agent:p.agent,kills:p.kills,deaths:p.deaths,assists:p.assists,acs:p.acs});});
 }
 if(!orderVerified){excluded.orderUnverified++;games=[];players=[];}
 const seen=new Set();for(const p of players){const k=p.gameNum+"|"+p.playerId;if(seen.has(k))throw Error("duplicate_player_game");seen.add(k);}
 // "final" in the header note marks a finished series; a live series also shows per-map rows and is never final.
 const final=/class="[^"]*match-header-vs-note[^"]*"[^>]*>\s*final\s*</i.test(html);
 const populated=games.filter(g=>g.playerStatsStatus==="populated").length;
 return {match:{matchId,datetime,eventId:Number.isSafeInteger(eventId)?eventId:null,team1Id:teamIds[0]??null,team2Id:teamIds[1]??null,final,completed:final&&populated>0,
  orderVerified,statsComplete:games.length>0&&populated===games.length},games,players,excluded};
}
async function collect(a,{client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),pages=[1],maxRequests=60,dry=false,budgetMs=Infinity}={}){
 const report={kind:"vlr_valorant_collection_v1",source:ORIGIN,dry,requests:0,stopped:null,failures:{},listed:0,alreadyDone:0,archived:0,games:0,playerGames:0,noTeamIds:0,excluded:{allMaps:0,noScore:0,incompleteRows:0,orderUnverified:0},noStatistics:0,finalMarked:0,namesPrinted:0,paidRequests:0};
 const fail=k=>report.failures[k]=(report.failures[k]??0)+1;
 const until=now().getTime()+budgetMs;let slot=null;
 const get=async p=>{if(report.stopped)return null;if(report.requests>=maxRequests){report.stopped="request_budget";return null;}if(now().getTime()>=until){report.stopped="time_budget";return null;}if(report.requests)await pause(3000);report.requests++;
  const r=await client(ORIGIN+p,{headers:{"User-Agent":UA,Accept:"text/html"},signal:AbortSignal.timeout(30000)});const b=Buffer.from(await r.arrayBuffer());
  if([401,403,429].includes(r.status)){report.stopped="http_"+r.status;return null;}if(r.status!==200){fail("http_"+r.status);return null;}
  return {path:p,observedAt:now().toISOString(),digest:sha(b),html:b.toString("utf8")};};
 for(const page of pages){
  const l=await get("/matches/results"+(page>1?"/?page="+page:""));if(!l)break;const ids=resultIds(l.html);report.listed+=ids.length;
  for(const id of ids){
   if(await a.read(BASE+"/done/"+id+".json",{missingOk:true})){report.alreadyDone++;continue;}
   const p=await get("/"+id+"/");if(!p)break;
   try{const x=parseMatch(p.html,id);for(const k in x.excluded)report.excluded[k]+=x.excluded[k];
    if(!x.games.some(g=>g.playerStatsStatus==="populated")){report.noStatistics++;continue;}if(!x.match.team1Id||!x.match.team2Id){report.noTeamIds++;continue;}
    report.games+=x.games.length;if(!x.match.statsComplete)report.statsIncomplete=(report.statsIncomplete??0)+1;report.playerGames+=x.players.length;if(x.match.final)report.finalMarked++;if(dry)continue;
    const doc={kind:"vlr_valorant_match_games_v1",source:ORIGIN,sourceUrl:ORIGIN+p.path,observedAt:p.observedAt,responseSha256:p.digest,matchClock:"utc_from_eastern",...x};
    const bytes=Buffer.from(JSON.stringify(doc)+"\n"),key=BASE+"/matches/"+p.observedAt.slice(0,10)+"/"+id+"-"+sha(bytes).slice(0,16)+".json";
    // Index before the done marker: an interrupted run can at worst index a match twice (readers dedupe by match id),
    // never mark a match done without indexing it.
    await immutable(a,key,bytes);slot=slot??await nextIndex(a,BASE+"/index/");await immutable(a,BASE+"/index/"+(slot++)+".json",Buffer.from(JSON.stringify({matchId:id,key})+"\n"));
    await immutable(a,BASE+"/done/"+id+".json",Buffer.from(JSON.stringify({matchId:id,key,games:x.games.length,playerGames:x.players.length})+"\n"));
    report.archived++;
   }catch(e){slot=null;fail(/^[a-z_]+$/.test(e.message)?e.message:"parse_failed");}
  }
 }
 return report;
}
// First free slot of a contiguous 1..n index chain in O(log n) reads (doubling, then binary search).
async function nextIndex(a,prefix){
 const has=async n=>Boolean(await a.read(prefix+n+".json",{missingOk:true}));
 if(!(await has(1)))return 1;let lo=1,hi=2;while(await has(hi)){lo=hi;hi*=2;}
 while(hi-lo>1){const mid=(lo+hi)>>1;if(await has(mid))lo=mid;else hi=mid;}return hi;
}
async function pool(items,n,fn){const out=new Array(items.length);let i=0;await Promise.all(Array.from({length:n},async()=>{while(i<items.length){const j=i++;out[j]=await fn(items[j]);}}));return out;}
// Final-status recheck for archived matches whose document is not marked final. The live match page is fetched again
// and only its own header ("final") counts as evidence; populated map rows never do. A newly final page is archived as a
// new immutable document (with supersedesKey) and appended to the index; the earlier document is left untouched. Each
// match is rechecked at most once per UTC day (recheck/<id>-<date>.json). Bounded requests, 3 s apart; counts only.
async function finalRecheck(a,{client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),maxRequests=40,dry=false,scanLimit=5000}={}){
 const report={kind:"vlr_valorant_final_recheck_v1",dry,scanned:0,notFinal:0,alreadyFinalLater:0,checkedToday:0,requests:0,stopped:null,nowFinal:0,stillNotFinal:0,
  parseFailed:0,incomplete:0,teamsChanged:0,archived:0,failures:{},namesPrinted:0,paidRequests:0};
 const n=Math.min((await nextIndex(a,BASE+"/index/"))-1,scanLimit),entries=[];
 const ixs=await pool(Array.from({length:n},(_,i)=>i+1),12,async k=>{const b=await a.read(BASE+"/index/"+k+".json",{missingOk:true});return b?JSON.parse(b.toString()):null;});
 const finalSeen=new Set(),docs=new Map();
 for(const e of ixs){if(!e?.key)continue;report.scanned++;const b=await a.read(e.key,{missingOk:true});if(!b)continue;const d=JSON.parse(b.toString());
  if(d.match?.final===true)finalSeen.add(d.match.matchId);else if(!docs.has(d.match?.matchId))docs.set(d.match?.matchId,{key:e.key,doc:d});}
 const day=now().toISOString().slice(0,10);let slot=null;
 for(const [id,{key,doc}] of docs){report.notFinal++;
  if(finalSeen.has(id)){report.alreadyFinalLater++;continue;}
  if(await a.read(BASE+"/recheck/"+id+"-"+day+".json",{missingOk:true})){report.checkedToday++;continue;}
  if(report.requests>=maxRequests){report.stopped="request_budget";break;}
  if(report.requests)await pause(3000);report.requests++;
  const r=await client(ORIGIN+"/"+id+"/",{headers:{"User-Agent":UA,Accept:"text/html"},signal:AbortSignal.timeout(30000)});const body=Buffer.from(await r.arrayBuffer());
  if([401,403,429].includes(r.status)){report.stopped="http_"+r.status;break;}
  if(r.status!==200){report.failures["http_"+r.status]=(report.failures["http_"+r.status]??0)+1;continue;}
  const observedAt=now().toISOString();let x;
  try{x=parseMatch(body.toString("utf8"),id);}catch{report.parseFailed++;continue;}
  let result="still_not_final";
  if(x.match.final!==true)report.stillNotFinal++;
  else if(!x.games.length||!x.match.statsComplete||x.players.length!==10*x.games.length){report.incomplete++;result="final_but_incomplete";}
  else if(x.match.team1Id!==doc.match.team1Id||x.match.team2Id!==doc.match.team2Id){report.teamsChanged++;result="final_but_teams_changed";}
  else{report.nowFinal++;result="final";
   if(!dry){const nd={kind:"vlr_valorant_match_games_v1",source:ORIGIN,sourceUrl:ORIGIN+"/"+id+"/",observedAt,responseSha256:sha(body),matchClock:"utc_from_eastern",
     finalEvidence:"vlr_match_header_final_recheck",supersedesKey:key,...x};
    const bytes=Buffer.from(JSON.stringify(nd)+"\n"),nk=BASE+"/matches/"+observedAt.slice(0,10)+"/"+id+"-"+sha(bytes).slice(0,16)+".json";
    await immutable(a,nk,bytes);slot=slot??await nextIndex(a,BASE+"/index/");await immutable(a,BASE+"/index/"+(slot++)+".json",Buffer.from(JSON.stringify({matchId:id,key:nk})+"\n"));report.archived++;}}
  if(!dry)await immutable(a,BASE+"/recheck/"+id+"-"+day+".json",Buffer.from(JSON.stringify({matchId:id,at:observedAt,result,responseSha256:sha(body)})+"\n"));
 }
 return report;
}
async function readAll(a){
 const n=(await nextIndex(a,BASE+"/index/"))-1,seen=new Set();
 const docs=await pool(Array.from({length:n},(_,i)=>i+1),12,async k=>{const ix=await a.read(BASE+"/index/"+k+".json",{missingOk:true});if(!ix)return null;const e=JSON.parse(ix.toString());
  const b=await a.read(e.key,{missingOk:true});return b?normalizeClock(JSON.parse(b.toString())):null;});
 // One document per match: the first final document when one exists (a later final-status recheck), else the first.
 const best=new Map();for(const d of docs){if(!d)continue;const id=d.match?.matchId,b=best.get(id);if(!b||(b.match?.final!==true&&d.match?.final===true))best.set(id,d);}
 return docs.filter(d=>d&&best.get(d.match?.matchId)===d&&!seen.has(d.match?.matchId)&&seen.add(d.match?.matchId));
}
if(require.main===module)(async()=>{
 const args=process.argv.slice(2),dry=args.includes("--dry");
 if(args.includes("--final-recheck")){const r=await finalRecheck(archiveFrom(process.env),{dry,maxRequests:Number(process.env.VLR_MAX_REQUESTS||40)});console.log(JSON.stringify(r));if(r.stopped&&r.stopped!=="request_budget")process.exitCode=1;return;}
 const from=Number(args.find(x=>/^--pages=/.test(x))?.split("=")[1]?.split("-")[0]??1),to=Number(args.find(x=>/^--pages=/.test(x))?.split("=")[1]?.split("-")[1]??from);
 const pages=[];for(let p=from;p<=Math.min(to,from+20);p++)pages.push(p);
 const r=await collect(archiveFrom(process.env),{dry,pages,maxRequests:Number(process.env.VLR_MAX_REQUESTS||60),budgetMs:Number(process.env.VLR_TIME_BUDGET_MIN||38)*60000});
 console.log(JSON.stringify(r));if(r.stopped&&r.stopped!=="request_budget")process.exitCode=1;
})().catch(e=>{console.error(JSON.stringify({status:"vlr_collection_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={easternToUtc,normalizeClock,resultIds,parseMatch,playerRow,collect,readAll,finalRecheck,nextIndex,BASE};
