"use strict";
// Reads immutable restricted settlements and committed official finals; writes counts-only challenger metrics. No network beyond R2 reads, no paid calls.
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {history}=require("./morning-paper-research.cjs");
const {evaluate}=require("../src/model-challenger-evaluation.cjs");
const base="morning/paper-cal-v1/assessments/";
async function readGrades(a,t,lookbackDays){
 const out=[];let docs=0;
 for(let i=0;i<=lookbackDays;i++){
  const d=dayClock(t-i*86400000).date;
  const intraday=i<=1?Array.from({length:48},(_,h)=>base+d+"-intraday-"+String(Math.floor(h/2)).padStart(2,"0")+(h%2?"30":"00")+".json"):[];
  for(const key of [base+d+".json",base+d+"-recovery.json",...intraday]){
   const raw=await a.read(key,{missingOk:true});if(!raw)continue;
   const doc=JSON.parse(raw.toString());
   if(doc?.kind!=="restricted_morning_paper_settlement_v1"||!Array.isArray(doc.grades))throw Error("invalid_settlement_archive");
   docs++;out.push(...doc.grades);
  }
 }
 return {grades:out,docs};
}
async function run(a,{now=()=>new Date(),lookbackDays=45,root=path.join(__dirname,"..")}={}){
 const t=Date.parse(now().toISOString()),at=new Date(t).toISOString();
 const {grades,docs}=await readGrades(a,t,lookbackDays);
 if(!docs)throw Error("no_settlement_archive");
 const finals=history(root,at,{context:true});
 return {...evaluate(grades,finals,{generatedAt:at}),sources:{settlementDocuments:docs,lookbackDays,officialFinals:finals.length}};
}
if(require.main===module)(async()=>{
 const out=process.argv[2];
 if(out!=="data/model-challenger-evaluation.json")throw Error("invalid_output");
 const s=await run(archiveFrom(process.env));
 fs.writeFileSync(out,JSON.stringify(s)+"\n");
 const brief=m=>Object.fromEntries(Object.entries(m).map(([k,v])=>[k,{n:v.n,hit:v.hitRate,brier:v.brier,logLoss:v.logLoss,ece:v.ece,vs:v.vsChampion??undefined}]));
 console.log(JSON.stringify({rows:s.rows,fitted:s.fitted,coverage:s.coverage,opponentJoin:s.opponentJoin,holdout:brief(s.holdout),
  holdoutBySport:Object.fromEntries(Object.entries(s.holdoutBySport).map(([k,v])=>[k,{rows:v.rows,supported:v.supportedOverChampion,models:brief(v.models)}]))}));
})().catch(e=>{console.error("Challenger evaluation stopped safely:",/^[a-z_]+$/.test(e?.message)?e.message:"unclassified");process.exitCode=1;});
module.exports={run};
