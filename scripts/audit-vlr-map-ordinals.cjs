"use strict";
// Counts-only audit of archived VLR.gg Valorant documents whose stored played-map ordinals may be shifted
// (RP-VALORANT-MODEL-99). Documents written before #1342 numbered only maps with usable player rows, so an unusable
// earlier map renumbered the later ones. Those documents carry no orderVerified field but do keep their exclusion counts:
//  - incompleteRows > 0: a scored map was dropped before numbering (possibly shifted; the dropped position is unknown);
//  - otherwise the stored maps must form a finished series (the winner takes the last map and has a strict majority of
//    the maps listed on the page); anything else is reported as shape_inconsistent, not as proven shifted.
// Original grades are matched to those documents by VLR match id. Reads only: no requests to VLR.gg, no writes, no names.
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const VLR=require("./collect-vlr-valorant.cjs");
const crypto=require("node:crypto");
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
async function audit(a,{now=()=>new Date()}={}){
 const report={kind:"vlr_valorant_map_ordinal_audit_v1",at:now().toISOString(),matches:0,documents:{},forecastDocs:0,gradeDocs:0,results:{},requests:0,written:0,namesPrinted:0,paidRequests:0};
 const byMatch=new Map();
 for(const d of await VLR.readAll(a)){const c=classify(d);report.matches++;bump(report.documents,c);byMatch.set(d.match.matchId,c);}
 const n=(await VLR.nextIndex(a,FORECASTS+"/index/"))-1;
 const docs=await pool(Array.from({length:n},(_,i)=>i+1),12,async k=>{
  const ix=await a.read(FORECASTS+"/index/"+k+".json",{missingOk:true});if(!ix)return null;const {key}=JSON.parse(ix.toString());
  const f=await a.read(key,{missingOk:true}),g=await a.read(FORECASTS+"/grades/"+sha(Buffer.from(key)).slice(0,32)+".json",{missingOk:true});
  return {f:f&&JSON.parse(f.toString()),g:g&&JSON.parse(g.toString())};});
 const affected=new Set();
 for(const x of docs){if(!x?.f)continue;report.forecastDocs++;if(!x.g)continue;report.gradeDocs++;
  const match=new Map((x.f.rows??[]).map(r=>[r.offerKey,r.bp?.matchId]));
  for(const r of x.g.results??[]){if(r.status!=="graded"&&r.status!=="void")continue;
   const id=match.get(r.offerKey),c=byMatch.get(id)??"match_not_archived";bump(report.results[c]??={},r.status);
   if(c==="possibly_shifted"||c==="shape_inconsistent"||c==="explicit_order_unverified")affected.add(id);}}
 report.matchesNeedingReviewWithResults=affected.size;
 return report;
}
if(require.main===module)audit(archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(JSON.stringify({status:"vlr_ordinal_audit_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={classify,audit};
