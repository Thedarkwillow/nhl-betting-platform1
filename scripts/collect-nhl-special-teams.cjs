"use strict";
// Hosted-only collector: official play-by-play + official shift pages -> reconstructed PP/PK seconds per skater, with
// independent situationCode agreement. Probe mode prints endpoint status and top-level schema keys only. Official-totals
// reconciliation is attempted only against endpoints the probe confirms; otherwise it is reported as not_reconciled.
const fs=require("node:fs"),path=require("node:path");
const {officialPbpUrl,officialShiftsUrl,validateShiftPages,seconds}=require("../src/nhl-official-period-events.cjs");
const {strengthSegments,specialTeamsSeconds,situationAgreement}=require("../src/nhl-special-teams.cjs");
const {sha}=require("./morning-board-identity-join.cjs");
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
async function officialToi(client,id){
 const u="https://api.nhle.com/stats/rest/en/skater/timeonice?isAggregate=false&isGame=true&start=0&limit=100&cayenneExp="+encodeURIComponent("gameId="+id);
 const j=await getJson(client,u);if(!Number.isSafeInteger(j.total)||!Array.isArray(j.data)||j.data.length!==j.total)throw Error("toi_incomplete");
 return new Map(j.data.map(r=>[r.playerId,{pp:r.ppTimeOnIce,sh:r.shTimeOnIce}]));
}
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
if(require.main===module){
 const mode=process.argv[2]||"collect",limit=Number(process.argv[3]||15),outFile=process.argv[4];
 run(process.cwd(),{mode,limit,delayMs:2500}).then(r=>{if(mode==="probe"){console.log(JSON.stringify(r));return;}
  if(outFile){const b=Buffer.from(JSON.stringify(r));fs.writeFileSync(outFile,b);}
  console.log(JSON.stringify({...summarize(r),digest:sha(Buffer.from(JSON.stringify(r)))}));}).catch(()=>{console.error("special-teams collection unavailable");process.exitCode=1;});
}
module.exports={run,reconstruct,reconcileOfficial,summarize,gameIds,probe};
