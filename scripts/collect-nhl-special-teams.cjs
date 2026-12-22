"use strict";
// Hosted-only collector: official play-by-play + official shift pages -> reconstructed PP/PK seconds per skater, with
// independent situationCode agreement. Probe mode prints endpoint status and top-level schema keys only. Official-totals
// reconciliation is attempted only against endpoints the probe confirms; otherwise it is reported as not_reconciled.
const fs=require("node:fs"),path=require("node:path");
const {officialPbpUrl,officialShiftsUrl,validateShiftPages,seconds}=require("../src/nhl-official-period-events.cjs");
const {strengthSegments,specialTeamsSeconds,situationAgreement}=require("../src/nhl-special-teams.cjs");
const {sha,archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const BASE="morning/nhl-special-teams/v1";
const START={1:0,2:1200,3:2400,4:3600};
const outDir="research/independent-traditional-history/nhl-regulation";
function gameIds(root,limit){
 const dir=path.join(root,outDir);if(!fs.existsSync(dir))return [];
 const ids=new Set();for(const f of fs.readdirSync(dir)){try{const d=JSON.parse(fs.readFileSync(path.join(dir,f)));if(/^\d{4}02\d{4}$/.test(d.eventId??""))ids.add(d.eventId);}catch{}}
 return [...ids].sort().reverse().slice(0,limit);
}
async function getJson(client,url){const r=await client(url,{redirect:"error",signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error("http_"+r.status);return JSON.parse(Buffer.from(await r.arrayBuffer()));}
class Diag extends Error{constructor(code,detail){super(code);this.detail=detail;}}
async function shifts(client,id){const pages=[];let loaded=0,total=null;
 for(let i=0;i<10;i++){const p=await getJson(client,officialShiftsUrl(id,{start:loaded,limit:500}));
  if(!Number.isSafeInteger(p.total)||!Array.isArray(p.data))throw new Diag("shift_schema",{page:i});
  if(total!==null&&p.total!==total)throw new Diag("shift_total_changed",{page:i,first:total,now:p.total});
  total=p.total;loaded+=p.data.length;pages.push(p);if(p.data.length===0||loaded>=total)break;}
 try{return validateShiftPages(pages,id).filter(r=>r.typeCode===517);}
 catch(e){throw new Diag(e.message,{total,loaded,pages:pages.length,pageSizes:pages.map(x=>x.data.length),typeCodes:[...new Set(pages.flatMap(x=>x.data.map(r=>r.typeCode)))].sort(),distinctIds:new Set(pages.flatMap(x=>x.data.map(r=>r.id))).size});}}
function reconstruct(pbp,shiftRows){
 const homeId=pbp.homeTeam?.id,awayId=pbp.awayTeam?.id,plays=pbp.plays??[];
 const r=strengthSegments(plays,{homeId,awayId}),agree=situationAgreement(plays,r.segments,{homeId,awayId});
 const pos=new Map((pbp.rosterSpots??[]).map(r=>[r.playerId,r.positionCode]));
 const by=new Map();
 for(const s of shiftRows){const a=START[s.period],b=seconds(s.startTime),c=seconds(s.endTime);if(a===undefined||b===null||c===null||c<b)continue;
  const k=s.playerId,e=by.get(k)??{playerId:k,side:s.teamId===homeId?1:s.teamId===awayId?-1:0,shifts:[]};e.shifts.push({startElapsed:a+b,endElapsed:a+c});by.set(k,e);}
 const players=[...by.values()].filter(p=>p.side!==0).map(p=>({playerId:p.playerId,pos:pos.get(p.playerId)??null,...specialTeamsSeconds(p.shifts,r.segments,p.side),total:p.shifts.reduce((n,x)=>n+x.endElapsed-x.startElapsed,0)}));
 return {gameEnd:r.gameEnd,issues:r.issues,situation:agree,players,ppSegmentSeconds:r.segments.filter(g=>g.diffHome!==0).reduce((n,g)=>n+g.end-g.start,0)};
}
// Official per-game PP/SH time on ice (seconds) for reconciliation.
const toiUrl=id=>"https://api.nhle.com/stats/rest/en/skater/timeonice?isAggregate=false&isGame=true&start=0&limit=100&cayenneExp="+encodeURIComponent("gameId="+id);
function parseToi(j){if(!Number.isSafeInteger(j.total)||!Array.isArray(j.data)||j.data.length!==j.total)throw Error("toi_incomplete");
 return new Map(j.data.map(r=>[r.playerId,{pp:r.ppTimeOnIce,sh:r.shTimeOnIce}]));}
const officialToi=async(client,id)=>parseToi(await getJson(client,toiUrl(id)));
function reconcileOfficial(allPlayers,official){
 const goalies=allPlayers.filter(p=>p.pos==="G").length,unknownPos=allPlayers.filter(p=>p.pos===null).length;
 const players=allPlayers.filter(p=>p.pos!=="G");
 let matched=0,exact=0,within2=0,absSum=0,missing=0,bad=0;const diffs=[];
 for(const p of players){const o=official.get(p.playerId);if(!o){missing++;continue;}
  if(!Number.isFinite(o.pp)||!Number.isFinite(o.sh)){bad++;continue;}
  matched++;const d=Math.abs(p.pp-o.pp)+Math.abs(p.pk-o.sh);absSum+=d;if(d===0)exact++;if(d<=2)within2++;diffs.push(d);}
 diffs.sort((a,b)=>a-b);
 return {players:players.length,goaliesExcluded:goalies,unknownPosition:unknownPos,matched,missingOfficial:missing,badOfficial:bad,exact,within2s:within2,meanAbsSeconds:matched?Math.round(absSum/matched*100)/100:null,p95AbsSeconds:diffs.length?diffs[Math.floor(diffs.length*.95)]:null};
}

// Incremental restricted-storage collection. Regular-season IDs are sequential (YYYY02NNNN). A game is stored once (immutable,
// readback-verified) and never re-requested. Unfinished games and shift charts that are not yet published (total 0) are skipped
// without storing, and a season frontier ends after two consecutive non-final games. Stops on 401/403/429.
const SEASON_GAMES=1312,FINAL=new Set(["FINAL","OFF"]);
const gameKey=id=>BASE+"/"+id+".json";
async function runArchive({archive,client=fetch,seasons=[2026,2025,2024,2023],maxGames=40,maxRequests=200,delayMs=2500,now=()=>new Date().toISOString()}){
 const out={kind:"nhl_special_teams_archive_run_v1",stored:0,alreadyArchived:0,notFinal:0,shiftsNotPublished:0,recentlyUnpublishedSkipped:0,seasonsSkippedForUnpublishedShifts:[],failures:{},requests:0,stoppedBy:null,perSeason:{},
  requestsByStage:{},failuresByStage:{},http400MarkersVerified:0,recentBadRequestSkipped:0,badRequestMarkerInvalid:0,seasonsYieldedForBadRequests:[]};
 // Unpublished shifts and HTTP 400 have different evidence. A 400 is not proof a game or stat is absent.
 const RETRY_DAYS=3,UNPUBLISHED_STREAK=10,BAD_REQUEST_LIMIT=3,BAD_REQUEST_MS=72*3600000,day=d=>String(d).slice(0,10);
 const sourceStages=new Set(["pbp","shifts","official_toi"]);
 const recentNoShifts=async id=>{for(let k=0;k<RETRY_DAYS;k++){const d=day(new Date(Date.parse(now())-k*86400000).toISOString());if(await archive.read(BASE+"/noshifts/"+id+"-"+d+".json",{missingOk:true}))return true;}return false;};
 const badKey=(id,d)=>BASE+"/http400/"+id+"-"+d+".json";
 const badReceipt=async id=>{
  const ts=Date.parse(now());if(!Number.isFinite(ts))throw Error("invalid_archive_clock");
  // Check the four UTC dates that could intersect the last 72 hours. No marker is a game archive.
  for(let k=0;k<=RETRY_DAYS;k++){
   const d=day(new Date(ts-k*86400000).toISOString()),b=await archive.read(badKey(id,d),{missingOk:true});if(b===null||b===undefined)continue;
   try{
    if(!Buffer.isBuffer(b)||b.length>4096)throw Error("invalid_marker");
    const r=JSON.parse(b),checked=Date.parse(r.checkedAt),retry=Date.parse(r.retryAfter);
    if(r.kind!=="nhl_special_teams_http400_hold_v1"||r.gameId!==String(id)||r.status!==400||!sourceStages.has(r.stage)||
     !Number.isFinite(checked)||checked>ts||day(r.checkedAt)!==d||day(new Date(checked).toISOString())!==d||retry!==checked+BAD_REQUEST_MS)throw Error("invalid_marker");
    if(ts<retry)return "recent";
   }catch{return "invalid";}
  }
  return null;
 };
 const writeBadReceipt=async(id,stage)=>{
  const checkedAt=now(),checked=Date.parse(checkedAt);if(!Number.isFinite(checked))throw Error("invalid_archive_clock");
  const retryAfter=new Date(checked+BAD_REQUEST_MS).toISOString();
  await immutable(archive,badKey(id,day(new Date(checked).toISOString())),Buffer.from(JSON.stringify({kind:"nhl_special_teams_http400_hold_v1",gameId:String(id),stage,status:400,checkedAt,retryAfter})+"\n"));
  out.http400MarkersVerified++;
 };
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 const call=async(stage,url)=>{if(out.requests>=maxRequests){out.stoppedBy="request_cap";throw new Diag("request_cap",{});}
  if(out.requests&&delayMs)await pause(delayMs);out.requests++;out.requestsByStage[stage]=(out.requestsByStage[stage]??0)+1;
  try{return await getJson(client,url);}catch(e){if(/^http_(401|403|429)$/.test(e.message))out.stoppedBy=e.message;throw e;}};
 const failure=(stage,k)=>{out.failures[k]=(out.failures[k]??0)+1;const s=out.failuresByStage[stage]??={};s[k]=(s[k]??0)+1;};
 for(const season of seasons){
  const ps=out.perSeason[season]={stored:0,already:0};let nonFinal=0,unpublished=0,bad=0;
  for(let n=1;n<=SEASON_GAMES;n++){
   if(out.stoppedBy||out.stored>=maxGames)return out;
   const id=season*1e6+20000+n;
   if(await archive.read(gameKey(id),{missingOk:true})){out.alreadyArchived++;ps.already++;continue;}
   if(await recentNoShifts(id)){out.recentlyUnpublishedSkipped++;if(++unpublished>=UNPUBLISHED_STREAK){out.seasonsSkippedForUnpublishedShifts.push(season);break;}continue;}
   const hold=await badReceipt(id);
   if(hold==="recent"){out.recentBadRequestSkipped++;continue;}
   if(hold==="invalid"){out.badRequestMarkerInvalid++;failure("archive","http400_marker_invalid");continue;}
   let stage="pbp";
   try{
    const pbp=await call(stage,officialPbpUrl(id));
    if(!FINAL.has(pbp.gameState)){out.notFinal++;if(++nonFinal>=2)break;continue;}
    nonFinal=0;
    const pages=[];let loaded=0,total=null;
    for(let i=0;i<10;i++){stage="shifts";const p=await call(stage,officialShiftsUrl(id,{start:loaded,limit:500}));
     if(!Number.isSafeInteger(p.total)||!Array.isArray(p.data))throw new Diag("shift_schema",{});
     if(total===0){break;}total=p.total;if(total===0){out.shiftsNotPublished++;pages.length=0;stage="archive";
      await immutable(archive,BASE+"/noshifts/"+id+"-"+day(now())+".json",Buffer.from(JSON.stringify({gameId:String(id),checkedAt:now()})+"\n"));break;}
     loaded+=p.data.length;pages.push(p);if(p.data.length===0||loaded>=total)break;}
    if(!pages.length){if(++unpublished>=UNPUBLISHED_STREAK){out.seasonsSkippedForUnpublishedShifts.push(season);break;}continue;}
    unpublished=0;stage="shift_validation";
    const rows=validateShiftPages(pages,id).filter(r=>r.typeCode===517),rec=reconstruct(pbp,rows);
    stage="official_toi";const rc=reconcileOfficial(rec.players,parseToi(await call(stage,toiUrl(id))));
    stage="archive";const bytes=Buffer.from(JSON.stringify({kind:"nhl_special_teams_game_v1",gameId:String(id),observedAt:now(),source:"official NHL play-by-play, shiftcharts and skater timeonice",...rec,reconciliation:rc})+"\n");
    await immutable(archive,gameKey(id),bytes);out.stored++;ps.stored++;
   }catch(e){
    if(e.message==="request_cap"&&out.stoppedBy)return out;
    const k=/^http_\d+$/.test(e.message)&&sourceStages.has(stage)?e.message:stage==="official_toi"?(e.message==="toi_incomplete"?e.message:"toi_failed"):
     e.message==="shift_schema"?e.message:stage==="shift_validation"&&/Incomplete|Unverified|Invalid|Changing/.test(e.message)?"shift_validation":"collection_failed";
    failure(stage,k);if(out.stoppedBy)return out;
    if(k==="http_400"){
     try{await writeBadReceipt(id,stage);}catch{failure("archive","http400_marker_write_failed");}
     if(++bad>=BAD_REQUEST_LIMIT){out.seasonsYieldedForBadRequests.push(season);break;}
    }
   }
  }
 }
 return out;
}
async function probe(client,id){
 const urls={pbp:officialPbpUrl(id),shifts:officialShiftsUrl(id,{limit:5}),
  toiGame:"https://api.nhle.com/stats/rest/en/skater/timeonice?isAggregate=false&isGame=true&limit=3&cayenneExp="+encodeURIComponent("gameId="+id),
  boxscore:"https://api-web.nhle.com/v1/gamecenter/"+id+"/boxscore"};
 const out={};for(const [k,u] of Object.entries(urls)){try{const j=await getJson(client,u);out[k]={ok:true,keys:Object.keys(j).slice(0,12),sample:Array.isArray(j.data)&&j.data[0]?Object.keys(j.data[0]):undefined};}catch(e){out[k]={ok:false,error:e.message};}}
 return out;
}
async function run(root,{client=fetch,limit=15,mode="collect",ids,delayMs=0}={}){
 const list=ids??gameIds(root,limit);
 if(mode==="probe")return {kind:"nhl_special_teams_probe_v1",game:list[0]??null,endpoints:list[0]?await probe(client,Number(list[0])):{}};
 const games=[],failures={},res0={};
 const pause=ms=>new Promise(r=>setTimeout(r,ms));let denied=false;
 for(const g of list){if(denied)break;if(delayMs)await pause(delayMs);try{const id=Number(g),pbp=await getJson(client,officialPbpUrl(id)),sh=await shifts(client,id),rec=reconstruct(pbp,sh);let rc=null;try{rc=reconcileOfficial(rec.players,await officialToi(client,id));}catch(e){rc={error:/^(http_\d+|toi_incomplete)$/.test(e.message)?e.message:"toi_failed"};}games.push({gameId:g,...rec,reconciliation:rc});}
  catch(e){if(e.detail){(res0.diagnostics??=[]).push({game:g,code:e.message.slice(0,60),...e.detail});}if(/^http_(429|403|401)$/.test(e.message))denied=true;const k=/^(http_\d+|Invalid NHL shiftchart.*|Incomplete NHL shiftchart pagination|Unverified NHL shiftchart.*|Missing official shiftchart pages)$/.test(e.message)?e.message.slice(0,60):/JSON|Unexpected/.test(e.message)?"parse_error":"collection_failed";failures[k]=(failures[k]??0)+1;}}
 return {kind:"nhl_special_teams_collection_v1",requestedGames:list.length,games,failures,diagnostics:res0.diagnostics??[],officialTotalsReconciled:games.some(x=>x.reconciliation&&!x.reconciliation.error)};
}
function summarize(res){
 const g=res.games??[],rates=g.map(x=>x.situation.rate).filter(x=>x!==null);
 return {games:g.length,requested:res.requestedGames,failures:res.failures,skaterRows:g.reduce((n,x)=>n+x.players.length,0),
  gamesWithIssues:g.filter(x=>x.issues.length).length,situationAgreementMin:rates.length?Math.min(...rates):null,
  situationAgreementMean:rates.length?Math.round(rates.reduce((a,b)=>a+b,0)/rates.length*1e4)/1e4:null,
  failureDiagnostics:res.diagnostics??[],reconciliation:(()=>{const r=g.map(x=>x.reconciliation).filter(x=>x&&!x.error);const sum=k=>r.reduce((n,x)=>n+(x[k]??0),0),m=sum("matched");return {goaliesExcluded:sum("goaliesExcluded"),unknownPosition:sum("unknownPosition"),games:r.length,errors:g.filter(x=>x.reconciliation?.error).length,matched:m,missingOfficial:sum("missingOfficial"),exactShare:m?Math.round(sum("exact")/m*1e4)/1e4:null,within2sShare:m?Math.round(sum("within2s")/m*1e4)/1e4:null,meanAbsSeconds:m?Math.round(r.reduce((n,x)=>n+x.meanAbsSeconds*x.matched,0)/m*100)/100:null,worstGameMeanAbs:r.length?Math.max(...r.map(x=>x.meanAbsSeconds??0)):null};})(),gamesWithPP:g.filter(x=>x.ppSegmentSeconds>0).length,officialTotalsReconciled:res.officialTotalsReconciled};
}
if(require.main===module&&process.argv[2]==="archive"){
 runArchive({archive:archiveFrom(process.env),maxGames:Math.min(Number(process.argv[3]||40),60)}).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error("special-teams archive unavailable");process.exitCode=1;});
}else if(require.main===module){
 const mode=process.argv[2]||"collect",limit=Number(process.argv[3]||15),outFile=process.argv[4];
 run(process.cwd(),{mode,limit,delayMs:2500}).then(r=>{if(mode==="probe"){console.log(JSON.stringify(r));return;}
  if(outFile){const b=Buffer.from(JSON.stringify(r));fs.writeFileSync(outFile,b);}
  console.log(JSON.stringify({...summarize(r),digest:sha(Buffer.from(JSON.stringify(r)))}));}).catch(()=>{console.error("special-teams collection unavailable");process.exitCode=1;});
}
module.exports={runArchive,gameKey,run,reconstruct,reconcileOfficial,summarize,gameIds,probe};
