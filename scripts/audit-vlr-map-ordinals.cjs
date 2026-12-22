"use strict";
// Counts-only audit of archived VLR.gg Valorant documents whose stored played-map ordinals may be shifted
// (RP-VALORANT-MODEL-99). Documents written before #1342 numbered only maps with usable player rows, so an unusable
// earlier map renumbered the later ones. Those documents carry no orderVerified field but do keep their exclusion counts:
//  - incompleteRows > 0: a scored map was dropped before numbering (possibly shifted; the dropped position is unknown);
//  - otherwise the stored maps must form a finished series (the winner takes the last map and has a strict majority of
//    the maps listed on the page); anything else is reported as shape_inconsistent, not as proven shifted.
// Original grades are matched to those documents by VLR match id. Reads only: no requests to VLR.gg, no writes, no names.
// --verify also re-reads the live page of each flagged match (paced 3 s, bounded) with the current parser, compares the
// played ordinal of every archived VLR map id, and re-settles the original graded rows of that match. Still writes nothing.
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const VLR=require("./collect-vlr-valorant.cjs");
const {settle}=require("../src/esports-cod-offers.cjs");
const crypto=require("node:crypto");
const UA="nhl-betting-platform1-research/1.0 (owner-permitted statistics research; github.com/Thedarkwillow/nhl-betting-platform1)";
const FORECASTS="morning/esports-valorant-forecast-v1";
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
const bump=(o,k,n=1)=>{o[k]=(o[k]??0)+n;};

function classify(d){
 if(typeof d?.match?.orderVerified==="boolean")return d.match.orderVerified?"explicit_ordinals":"explicit_order_unverified";
 const ex=d?.excluded;if(!ex||!Number.isSafeInteger(ex.incompleteRows)||!Number.isSafeInteger(ex.noScore))return "no_exclusion_counts";
 if(ex.incompleteRows>0)return "possibly_shifted";
 if(d.match?.final!==true)return "not_final";
 const wins=[0,0];let last=null;
 for(const g of [...(d.games??[])].sort((a,b)=>a.gameNum-b.gameNum)){last=g.team1Score>g.team2Score?0:g.team2Score>g.team1Score?1:null;if(last===null)return "shape_inconsistent";wins[last]++;}
 const w=wins[0]>wins[1]?0:wins[1]>wins[0]?1:null,listed=(d.games?.length??0)+ex.noScore;
 return w!==null&&last===w&&wins[w]>listed/2?"series_shape_consistent":"shape_inconsistent";
}
async function pool(items,n,fn){const out=new Array(items.length);let i=0;await Promise.all(Array.from({length:n},async()=>{while(i<items.length){const j=i++;out[j]=await fn(items[j]);}}));return out;}
const FLAGGED=["possibly_shifted","shape_inconsistent","explicit_order_unverified"];
// Archived map ids against the explicit played ordinals of a freshly parsed page.
function compare(old,x){
 if(!x.match.final)return "live_not_final";
 if(!x.match.orderVerified)return "live_order_unverified";
 const at=new Map(x.games.filter(g=>g.vlrGameId!=null).map(g=>[g.vlrGameId,g.gameNum]));
 if(!old.games.length||old.games.some(g=>!at.has(g.vlrGameId)))return "map_ids_differ";
 if(old.games.some(g=>at.get(g.vlrGameId)!==g.gameNum))return "ordinals_shifted";
 return x.games.length===old.games.length?"ordinals_same":"ordinals_same_extra_maps";
}
async function verify(flagged,rowsByMatch,{client,pause,now,maxRequests}){
 const out={requests:0,stopped:null,failures:{},matches:{},rows:{}};
 for(const {d,c} of flagged){
  if(out.requests>=maxRequests){out.stopped="request_budget";break;}
  if(out.requests)await pause(3000);out.requests++;
  const id=d.match.matchId,r=await client("https://www.vlr.gg/"+id+"/",{headers:{"User-Agent":UA,Accept:"text/html"},signal:AbortSignal.timeout(30000)});
  const html=Buffer.from(await r.arrayBuffer()).toString("utf8");
  if([401,403,429].includes(r.status)){out.stopped="http_"+r.status;break;}if(r.status!==200){bump(out.failures,"http_"+r.status);continue;}
  let x;try{x=VLR.parseMatch(html,id);}catch{bump(out.failures,"parse");continue;}
  const k=compare(d,x);bump(out.matches[c]??={},k+(x.match.statsComplete?"|stats_complete":"|stats_incomplete"));
  for(const {row,result} of rowsByMatch.get(id)??[]){
   const s=x.match.completed?settle(row,x,{now:now().getTime()}):{status:"pending",reason:"not_final"};
   const v=s.status!==result.status?"was_"+result.status+"_now_"+s.status:s.status!=="graded"?"same":s.actual===result.actual?"same":s.outcome===result.outcome?"actual_changed_outcome_same":"outcome_changed";
   bump(out.rows[k]??={},v);}
 }
 return out;
}
async function audit(a,{now=()=>new Date(),live=false,client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),maxRequests=30}={}){
 const report={kind:"vlr_valorant_map_ordinal_audit_v1",at:now().toISOString(),matches:0,documents:{},forecastDocs:0,gradeDocs:0,results:{},requests:0,written:0,namesPrinted:0,paidRequests:0};
 const byMatch=new Map(),flagged=[],rowsByMatch=new Map();
 for(const d of await VLR.readAll(a)){const c=classify(d);report.matches++;bump(report.documents,c);byMatch.set(d.match.matchId,c);if(FLAGGED.includes(c))flagged.push({d,c});}
 const n=(await VLR.nextIndex(a,FORECASTS+"/index/"))-1;
 const docs=await pool(Array.from({length:n},(_,i)=>i+1),12,async k=>{
  const ix=await a.read(FORECASTS+"/index/"+k+".json",{missingOk:true});if(!ix)return null;const {key}=JSON.parse(ix.toString());
  const f=await a.read(key,{missingOk:true}),g=await a.read(FORECASTS+"/grades/"+sha(Buffer.from(key)).slice(0,32)+".json",{missingOk:true});
  return {f:f&&JSON.parse(f.toString()),g:g&&JSON.parse(g.toString())};});
 const affected=new Set();
 for(const x of docs){if(!x?.f)continue;report.forecastDocs++;if(!x.g)continue;report.gradeDocs++;
  const match=new Map((x.f.rows??[]).map(r=>[r.offerKey,r]));
  for(const r of x.g.results??[]){if(r.status!=="graded"&&r.status!=="void")continue;
   const row=match.get(r.offerKey),id=row?.bp?.matchId,c=byMatch.get(id)??"match_not_archived";bump(report.results[c]??={},r.status);
   if(FLAGGED.includes(c)){affected.add(id);(rowsByMatch.get(id)??rowsByMatch.set(id,[]).get(id)).push({row,result:r});}}}
 report.matchesNeedingReviewWithResults=affected.size;
 if(live){report.live=await verify(flagged,rowsByMatch,{client,pause,now,maxRequests});report.requests=report.live.requests;}
 return report;
}
if(require.main===module)audit(archiveFrom(process.env),{live:process.argv.includes("--verify")}).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(JSON.stringify({status:"vlr_ordinal_audit_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={classify,compare,audit};
