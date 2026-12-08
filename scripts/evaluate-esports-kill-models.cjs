"use strict";
// Loads archived BreakingPoint COD and CS2 match documents and publishes the aggregate kill-model backtest.
// COD: finished-season manifests list completed match ids; each id's done-v2 marker names its archived document.
// CS2: one owner-permitted listing request gives completed match ids; each id's done marker names its document.
// Reads only the restricted archive plus at most one paced listing request; writes aggregate metrics only.
const fs=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {evaluate,validatePublic}=require("../src/esports-kill-model.cjs");
const BASE="morning/esports-breakingpoint-cod-v1",CS2_BASE=BASE.replace("cod","cs2");
const ORIGIN="https://www.breakingpoint.gg";
const UA="nhl-betting-platform1-research/1.0 (owner-permitted statistics research; github.com/Thedarkwillow/nhl-betting-platform1)";

async function pool(items,n,fn){const out=[];let i=0;await Promise.all(Array.from({length:n},async()=>{while(i<items.length){const j=i++;out[j]=await fn(items[j]);}}));return out;}
async function docsFor(a,ids,doneKey,report){
 const docs=[];
 await pool(ids,12,async id=>{
  const m=await a.read(doneKey(id),{missingOk:true});if(!m){report.notArchived++;return;}
  let key;try{key=JSON.parse(m.toString()).key;}catch{report.badMarkers++;return;}
  const b=await a.read(key,{missingOk:true});if(!b){report.missingDocuments++;return;}
  try{docs.push(JSON.parse(b.toString()));report.documents++;}catch{report.badDocuments++;}
 });
 return docs;
}
async function codDocs(a,{maxSeason=150}={}){
 const report={seasonsWithManifest:0,matchIds:0,documents:0,notArchived:0,badMarkers:0,missingDocuments:0,badDocuments:0};
 const ids=new Set();
 await pool(Array.from({length:maxSeason},(_,i)=>i+1),12,async s=>{
  for(const v of ["-cdl","-all"]){const m=await a.read(BASE+"/history/season-"+s+v+"-manifest-v2.json",{missingOk:true});
   if(m){report.seasonsWithManifest++;for(const id of JSON.parse(m.toString()).matchIds??[])if(Number.isSafeInteger(id))ids.add(id);}}
 });
 report.matchIds=ids.size;
 return {docs:await docsFor(a,[...ids],id=>BASE+"/history/done-v2/"+id+".json",report),report};
}
async function cs2Docs(a,{client=fetch}={}){
 const report={listed:0,documents:0,notArchived:0,badMarkers:0,missingDocuments:0,badDocuments:0,listing:null};
 let ids=[];
 try{
  const r=await client(ORIGIN+"/api/trpc/cached.matches.fetchCompletedMatches?input="+encodeURIComponent(JSON.stringify({json:{seeOnlyCDL:false,slug:"cs2"}})),{headers:{"User-Agent":UA,Accept:"application/json"},signal:AbortSignal.timeout(30000)});
  report.listing="http_"+r.status;
  if(r.status===200){const d=JSON.parse(await r.text())?.result?.data?.json;ids=(Array.isArray(d)?d:d?.data??[]).map(x=>x?.id).filter(Number.isSafeInteger);}
 }catch{report.listing="unavailable";}
 report.listed=ids.length;
 return {docs:await docsFor(a,ids,id=>CS2_BASE+"/done/"+id+".json",report),report};
}
async function run(a,{now=()=>new Date(),client=fetch}={}){
 const cod=await codDocs(a),cs2=await cs2Docs(a,{client});
 const out=evaluate({COD:cod.docs,CS2:cs2.docs},{generatedAt:now().toISOString()});
 out.sources={COD:cod.report,CS2:cs2.report,source:"BreakingPoint (owner-reported full permission, 2026-12-07)"};
 validatePublic(out);
 return out;
}
if(require.main===module)(async()=>{
 const target=process.argv[2];
 if(target!=="data/esports-kill-model-evaluation.json")throw Error("invalid_output");
 const out=await run(archiveFrom(process.env));
 fs.writeFileSync(target,JSON.stringify(out)+"\n");
 const brief=r=>({matches:r.matches,evaluated:r.evaluatedMatches,skipped:r.skipped,models:r.models,vsRecent:r.modelVsRecentAverage});
 console.log(JSON.stringify({sources:out.sources,COD:brief(out.results.COD),CS2:brief(out.results.CS2)}));
})().catch(e=>{console.error(JSON.stringify({status:"esports_kill_model_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={run,codDocs,cs2Docs};
