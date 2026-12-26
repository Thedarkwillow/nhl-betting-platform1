"use strict";
// OpenDota professional match history (free public API; stays far inside the free tier: <=150 requests per run,
// 2 s apart; a 429 at 1.1 s pacing on Dec 8 stopped the run cleanly). Walks /proMatches backwards from the newest match. Each run resumes below the lowest match id
// reached by earlier runs (checkpoint chain cursor-v2/1, cursor-v2/2, ...), so history advances and nothing is fetched
// twice (per-match done markers). Each match (one Dota 2 map) is archived with per-player map statistics.
const crypto=require("node:crypto");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const OD="https://api.opendota.com/api",BASE="morning/esports-opendota-pro-v1";
// Second checkpoint chain. The first one (BASE/cursor/) moved below a whole page even when the request cap stopped the run
// inside it, so the rest of that page was never fetched. This chain restarts at the newest match and walks the same range
// again; done markers mean that only the skipped matches are requested.
const CURSOR=BASE+"/cursor-v2/";
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
const int=x=>Number.isSafeInteger(x);
function matchDoc(m,observedAt){
 if(!int(m?.match_id)||!int(m.start_time)||!int(m.duration)||m.duration<600||!Array.isArray(m.players)||m.players.length!==10||typeof m.radiant_win!=="boolean")throw Error("match_incomplete");
 const rt=m.radiant_team_id??m.radiant_team?.team_id,dt=m.dire_team_id??m.dire_team?.team_id;
 if(!int(rt)||!int(dt)||rt===dt)throw Error("teams_missing");
 const players=m.players.map(p=>{
  if(!int(p?.account_id)||p.account_id<=0||!int(p.kills)||!int(p.deaths)||!int(p.assists)||!int(p.hero_id))throw Error("player_incomplete");
  const radiant=typeof p.isRadiant==="boolean"?p.isRadiant:p.player_slot<128;
  return {accountId:p.account_id,teamId:radiant?rt:dt,opponentTeamId:radiant?dt:rt,radiant,heroId:p.hero_id,kills:p.kills,deaths:p.deaths,assists:p.assists,
   lastHits:int(p.last_hits)?p.last_hits:null,denies:int(p.denies)?p.denies:null,gpm:int(p.gold_per_min)?p.gold_per_min:null,xpm:int(p.xp_per_min)?p.xp_per_min:null,
   lane:int(p.lane)?p.lane:null,laneRole:int(p.lane_role)?p.lane_role:null,heroDamage:int(p.hero_damage)?p.hero_damage:null};
 });
 if(new Set(players.map(p=>p.accountId)).size!==10||players.filter(p=>p.radiant).length!==5)throw Error("player_identity");
 return {kind:"opendota_pro_match_v1",source:OD,observedAt,matchId:m.match_id,startTime:new Date(m.start_time*1000).toISOString(),durationSeconds:m.duration,
  leagueId:int(m.leagueid)?m.leagueid:null,seriesId:int(m.series_id)?m.series_id:null,seriesType:int(m.series_type)?m.series_type:null,patch:int(m.patch)?m.patch:null,
  radiantTeamId:rt,direTeamId:dt,radiantWin:m.radiant_win,radiantScore:int(m.radiant_score)?m.radiant_score:null,direScore:int(m.dire_score)?m.dire_score:null,players};
}
// Rate-limit headers of a response, integers only (e.g. x-rate-limit-remaining-day). The receipt keeps the last values seen, so
// the free allowance is read from OpenDota itself. Nothing here changes the request cap or the pacing.
function rateLimits(headers){const out={};if(typeof headers?.forEach!=="function")return out;
 headers.forEach((v,k)=>{if(/^(x-)?rate-?limit-[a-z-]{1,40}$/i.test(k)&&/^-?\d{1,9}$/.test(String(v).trim()))out[k.toLowerCase()]=Number(v);});return out;}
async function collect(a,{client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),maxRequests=150,gap=2000}={}){
 const archivedKeys=[];
 const report={kind:"opendota_pro_history_run_v1",requests:0,stopped:null,pages:0,listed:0,alreadyDone:0,archived:0,rejected:{},cursorFrom:null,cursorTo:null,oldestStart:null,paidRequests:0};
 const get=async url=>{if(report.requests>=maxRequests){report.stopped="request_cap";return null;}if(report.requests)await pause(gap);report.requests++;
  const r=await client(url,{headers:{Accept:"application/json","User-Agent":"nhl-betting-platform1-research/1.0"},signal:AbortSignal.timeout(30000)});
  const seen=rateLimits(r.headers);if(Object.keys(seen).length){report.rateLimitFirst??=seen;report.rateLimitLast=seen;}
  if(r.status===429||r.status===403){report.stopped="http_"+r.status;return null;}if(r.status!==200)return {status:r.status};return {status:200,bytes:Buffer.from(await r.arrayBuffer())};};
 // Checkpoint chain: the lowest match id reached so far.
 let n=0,cursor=null;for(;;){const c=await a.read(CURSOR+(n+1)+".json",{missingOk:true});if(!c)break;n++;cursor=JSON.parse(c.toString()).lowestMatchId;}
 report.cursorFrom=cursor;let lowest=cursor;
 const pages=[null,cursor].filter((x,i)=>i===0||x);// newest page first (new matches), then continue below the cursor
 for(const start of pages){let below=start;
  for(let p=0;p<20&&!report.stopped;p++){
   const r=await get(OD+"/proMatches"+(below?"?less_than_match_id="+below:""));if(!r||r.status!==200)break;report.pages++;
   const list=JSON.parse(r.bytes.toString()).filter(x=>int(x?.match_id));if(!list.length)break;report.listed+=list.length;
   list.sort((x,y)=>y.match_id-x.match_id);let fresh=0,cut=null;
   for(const x of list){
    if(await a.read(BASE+"/done/"+x.match_id+".json",{missingOk:true})){report.alreadyDone++;continue;}
    const d=await get(OD+"/matches/"+x.match_id);if(!d){cut=x.match_id;break;}if(d.status!==200){report.rejected["http_"+d.status]=(report.rejected["http_"+d.status]??0)+1;continue;}
    let doc;try{doc=matchDoc(JSON.parse(d.bytes.toString()),now().toISOString());}catch(e){const k=/^[a-z_]+$/.test(e.message)?e.message:"parse_failed";report.rejected[k]=(report.rejected[k]??0)+1;
     // Whether the list page already named both teams: shows if a rejected match is recoverable, or needed no request at all.
     if(k==="teams_missing"){const c=report.teamsMissingInList??={both:0,one:0,none:0};c[["none","one","both"][[x.radiant_team_id,x.dire_team_id].filter(int).length]]++;}
     await immutable(a,BASE+"/done/"+x.match_id+".json",Buffer.from(JSON.stringify({matchId:x.match_id,rejected:k})+"\n"));continue;}
    const bytes=Buffer.from(JSON.stringify(doc)+"\n"),key=BASE+"/matches/"+doc.startTime.slice(0,7)+"/"+doc.matchId+"-"+sha(bytes).slice(0,16)+".json";
    await immutable(a,key,bytes);await immutable(a,BASE+"/done/"+x.match_id+".json",Buffer.from(JSON.stringify({matchId:x.match_id,key})+"\n"));
    archivedKeys.push(key);report.archived++;fresh++;if(!report.oldestStart||doc.startTime<report.oldestStart)report.oldestStart=doc.startTime;
   }
   below=Math.min(...list.map(x=>x.match_id));
   const reached=cut===null?below:cut+1;if(lowest===null||reached<lowest)lowest=reached;// an unfetched match stays below the checkpoint
   if(cut!==null)report.leftForNextRun=list.filter(x=>x.match_id<=cut).length;
   if(start===null&&cursor!==null&&fresh===0)break;// newest pages already known: jump to the cursor
  }
 }
 if(archivedKeys.length){let k=0;while(await a.read(BASE+"/index/"+(k+1)+".json",{missingOk:true}))k++;
  await immutable(a,BASE+"/index/"+(k+1)+".json",Buffer.from(JSON.stringify({keys:archivedKeys,at:now().toISOString()})+"\n"));report.indexPart=k+1;}
 if(lowest!==null&&lowest!==cursor){await immutable(a,CURSOR+(n+1)+".json",Buffer.from(JSON.stringify({lowestMatchId:lowest,at:now().toISOString()})+"\n"));report.cursorTo=lowest;}
 return report;
}
// Storage has no list API: each run appends an immutable index part (index/1, index/2, ...) naming its archived keys.
// Reads every archived match document in index order. Documents are fetched with bounded concurrency: one serial
// GET per match grew past the 20-minute binding-manifest step limit once history reached thousands of maps
// (run 50136903661 was cancelled inside the Dota forecast freeze). Output order and contents are unchanged.
async function readAll(a,{maxParts=5000,concurrency=16}={}){const keys=[];for(let k=1;k<=maxParts;k++){const p=await a.read(BASE+"/index/"+k+".json",{missingOk:true});if(!p)break;
 keys.push(...(JSON.parse(p.toString()).keys??[]));}
 const out=new Array(keys.length);let next=0;
 const worker=async()=>{while(next<keys.length){const i=next++;const b=await a.read(keys[i],{missingOk:true});out[i]=b?JSON.parse(b.toString()):undefined;}};
 await Promise.all(Array.from({length:Math.max(1,Math.min(concurrency,keys.length))},worker));
 return out.filter(d=>d!==undefined);}
if(require.main===module)collect(archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(JSON.stringify({status:"opendota_history_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={matchDoc,rateLimits,collect,readAll,BASE};
