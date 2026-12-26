"use strict";
// CS2 per-map player history from the public Kaggle dataset ektarr/counter-strike-pro-matches (CC BY-SA 4.0; owner
// direction 2026-12-12 to use Kaggle; free API key in secret KAGGLE_KEY, sent as a Bearer token). Each new dataset
// version is archived once, byte for byte, in restricted R2 with its license, version, last-update clock and SHA-256.
// Nothing is published; logs carry counts only. The dataset page does not name its upstream source, so every record
// keeps upstreamSource "unstated_by_uploader".
const crypto=require("node:crypto");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const API="https://www.kaggle.com/api/v1",DATASET="ektarr/counter-strike-pro-matches",FILE="cs2_all_tiers_games.csv",BASE="morning/esports-kaggle-cs2-v1";
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
function parseCsv(text){
 const rows=[];let row=[],f="",q=false;
 for(let i=0;i<text.length;i++){const c=text[i];
  if(q){if(c==='"'){if(text[i+1]==='"'){f+='"';i++;}else q=false;}else f+=c;continue;}
  if(c==='"')q=true;else if(c===","){row.push(f);f="";}else if(c==="\n"){row.push(f.replace(/\r$/,""));rows.push(row);row=[];f="";}else f+=c;}
 if(f!==""||row.length){row.push(f.replace(/\r$/,""));rows.push(row);}
 return rows;
}
const num=x=>{if(x===undefined||x===null||String(x).trim()===""||/^nan$/i.test(x))return null;const n=Number(x);return Number.isFinite(n)?n:null;};
const id=x=>{const s=String(x??"").trim().replace(/\.0$/,"");return /^-?\d+$/.test(s)?s:null;};
const STATS=["kills","deaths","assists","adr","kast","kddiff"];
// One map per record; aggregated match rows (is_total) and rows without 10 identified players with kills are rejected.
// partial (optional array): rejected maps that still hold at least 8 of the 10 players with kills are added there, marked
// partial. They are for settling a player who is present; they never enter the history a forecast is made from.
function mapRecords(text,{version=null,names=null,teamLabels=null,partial=null}={}){
 const rows=parseCsv(text),head=rows.shift()||[],ix=Object.fromEntries(head.map((h,i)=>[h.trim(),i])),out=[],reject={};
 const need=["match_id","game_id","team1_id","team2_id","map_name","datetime","is_total","score1_game","score2_game"];
 if(need.some(k=>!(k in ix)))throw Error("schema_changed");
 const g=(r,k)=>r[ix[k]];const bad=k=>{reject[k]=(reject[k]||0)+1;};
 for(const r of rows){
  if(r.length<2)continue;
  if(/^true$/i.test(String(g(r,"is_total")).trim())){bad("aggregate_row");continue;}
  const matchId=id(g(r,"match_id")),gameId=id(g(r,"game_id")),t1=id(g(r,"team1_id")),t2=id(g(r,"team2_id")),at=Date.parse(String(g(r,"datetime")).trim().replace(" ","T")+(/[zZ]|[+-]\d\d:?\d\d$/.test(g(r,"datetime"))?"":"Z"));
  if(!matchId||!gameId||Number(gameId)<0||!t1||!t2||t1===t2||!Number.isFinite(at)){bad("ids_or_clock");continue;}
  const players=[];
  for(const side of [1,2])for(let p=1;p<=5;p++){const pre="team"+side+"_player"+p;
   const pid=id(g(r,pre+"_id")),kills=num(g(r,pre+"_kills"));
   if(!pid||kills===null)continue;
   players.push({playerId:pid,teamId:side===1?t1:t2,opponentTeamId:side===1?t2:t1,side,...Object.fromEntries(STATS.map(s=>[s,num(g(r,pre+"_"+s))]))});
   // Names stay in memory for exact-name identity binding only; they are never written to records or logs.
   if(names&&ix[pre]!==undefined){const nm=String(g(r,pre)??"").trim();if(nm)names.set(pid,nm);}}
  const distinct=new Set(players.map(p=>p.playerId)).size===players.length,full=players.length===10&&distinct;
  if(!full){bad("players_incomplete");if(!partial||players.length<8||!distinct)continue;}
  // Team labels also stay in memory only, for team continuity across changed source team ids (esports-cs2-team-identity.cjs).
  if(teamLabels)for(const [t,k] of [[t1,"team1"],[t2,"team2"]])if(ix[k]!==undefined&&!teamLabels.has(matchId+"|"+t))teamLabels.set(matchId+"|"+t,String(g(r,k)??"").trim());
  const s1=num(g(r,"score1_game")),s2=num(g(r,"score2_game"));
  (full?out:partial).push({...(full?{}:{partial:true}),source:"kaggle:"+DATASET,datasetVersion:version,matchId,gameId,tournament:g(r,"tournament")??null,tier:null,bestOf:num(g(r,"bestOf")),
   score1Match:num(g(r,"score1_match")),score2Match:num(g(r,"score2_match")),mapName:String(g(r,"map_name")||"").trim()||null,startAt:new Date(at).toISOString(),team1Id:t1,team2Id:t2,score1:s1,score2:s2,rounds:s1!==null&&s2!==null?s1+s2:null,players});
 }
 return {records:out,rejected:reject,header:head.length};
}
async function collect(a,env=process.env,{client=fetch,now=()=>new Date()}={}){
 const key=String(env.KAGGLE_KEY||env.KAGGLE_API_TOKEN||"").trim(),report={kind:"kaggle_cs2_collection_v1",dataset:DATASET,requests:0,paidRequests:0,namesPrinted:0};
 if(!key){report.status="missing_credential";return report;}
 const headers={Authorization:"Bearer "+key};
 const view=await client(API+"/datasets/view/"+DATASET,{headers:{...headers,Accept:"application/json"}});report.requests++;
 if(!view.ok){report.status="view_http_"+view.status;return report;}
 const v=await view.json(),version=Number.isSafeInteger(v.currentVersionNumber)?v.currentVersionNumber:null;
 report.datasetVersion=version;report.lastUpdated=v.lastUpdated??null;report.license=v.licenseName??null;
 if(version===null){report.status="version_missing";return report;}
 if(!/^CC BY-SA 4\.0$|^CC0/i.test(String(report.license||""))){report.status="license_changed";return report;}
 if(await a.read(BASE+"/versions/"+version+".json",{missingOk:true})){report.status="version_already_archived";return report;}
 const dl=await client(API+"/datasets/download/"+DATASET+"/"+encodeURIComponent(FILE)+"?datasetVersionNumber="+version,{headers});report.requests++;
 if(!dl.ok){report.status="download_http_"+dl.status;return report;}
 const bytes=Buffer.from(await dl.arrayBuffer());
 if(bytes.length<1000||bytes.length>200_000_000||bytes[0]===0x50&&bytes[1]===0x4b){report.status=bytes[0]===0x50?"zipped_unexpected":"size_out_of_bounds";return report;}
 const digest=sha(bytes),parsed=mapRecords(bytes.toString("utf8"),{version});
 if(parsed.records.length<1000){report.status="too_few_maps";report.maps=parsed.records.length;return report;}
 const observedAt=now().toISOString(),rawKey=BASE+"/raw/v"+version+"-"+digest.slice(0,16)+".csv";
 await immutable(a,rawKey,bytes);
 const dates=parsed.records.map(r=>r.startAt).sort();
 const manifest={kind:"kaggle_cs2_dataset_version_v1",dataset:DATASET,file:FILE,datasetVersion:version,lastUpdated:report.lastUpdated,license:report.license,
  attribution:"Kaggle dataset "+DATASET+" (CC BY-SA 4.0)",upstreamSource:"unstated_by_uploader",observedAt,responseSha256:digest,bytes:bytes.length,rawKey,
  maps:parsed.records.length,players:new Set(parsed.records.flatMap(r=>r.players.map(p=>p.playerId))).size,oldestMap:dates[0],newestMap:dates[dates.length-1],rejected:parsed.rejected};
 await immutable(a,BASE+"/versions/"+version+".json",Buffer.from(JSON.stringify(manifest)+"\n"));
 let n=1;while(await a.read(BASE+"/index/"+n+".json",{missingOk:true}))n++;
 await immutable(a,BASE+"/index/"+n+".json",Buffer.from(JSON.stringify({datasetVersion:version,manifest:BASE+"/versions/"+version+".json",at:observedAt})+"\n"));
 Object.assign(report,{status:"archived_immutable_readback_verified",maps:manifest.maps,players:manifest.players,oldestMap:manifest.oldestMap,newestMap:manifest.newestMap,rejected:parsed.rejected,indexPart:n});
 return report;
}
// Newest archived version, parsed into per-map records.
async function readLatest(a,{names=null,teamLabels=null,partial=null}={}){
 let n=1,last=null;for(;;){const p=await a.read(BASE+"/index/"+n+".json",{missingOk:true});if(!p)break;last=JSON.parse(p.toString());n++;}
 if(!last)return null;const m=JSON.parse((await a.read(last.manifest)).toString()),raw=await a.read(m.rawKey);
 if(sha(raw)!==m.responseSha256)throw Error("raw_digest_mismatch");
 return {manifest:m,...mapRecords(raw.toString("utf8"),{version:m.datasetVersion,names,teamLabels,partial})};
}
if(require.main===module)collect(archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(JSON.stringify({status:"kaggle_cs2_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={parseCsv,mapRecords,collect,readLatest,BASE,DATASET};
