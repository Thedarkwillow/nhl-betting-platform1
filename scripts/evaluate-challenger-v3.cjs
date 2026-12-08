"use strict";
// Runs challenger v3 against the frozen v1 and v2 revisions on the same graded forecasts and archived finals.
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {readGrades,finalsAsOfEachFreeze,attachSpecialTeams}=require("./evaluate-model-challengers.cjs");
const {history}=require("./morning-paper-research.cjs");
const {evaluateV3,validatePublic,V3_FILES}=require("../src/challenger-v3-evaluation.cjs");
const revision=(root=path.join(__dirname,".."))=>require("node:crypto").createHash("sha256").update(Buffer.concat(V3_FILES.map(f=>fs.readFileSync(path.join(root,f))))).digest("hex").slice(0,16);
async function run(a,{now=()=>new Date(),lookbackDays=45,root=path.join(__dirname,"..")}={}){
 const t=Date.parse(now().toISOString()),at=new Date(t).toISOString();
 const {grades,docs}=await readGrades(a,t,lookbackDays);if(!docs)throw Error("no_settlement_archive");
 const finals=finalsAsOfEachFreeze(root,grades,at,history);await attachSpecialTeams(a,finals,at);
 const reg=JSON.parse(fs.readFileSync(path.join(root,"config/challenger-v3-reserve.json"),"utf8"));
 const out=evaluateV3(grades,finals,{generatedAt:at,reserve:{opensFrom:reg.opensFrom,frozenRevision:reg.frozenRevision,currentRevision:revision(root)}});
 out.sources={settlementDocuments:docs,lookbackDays,officialFinals:finals.length};
 validatePublic(out);return out;
}
if(require.main===module)(async()=>{
 const target=process.argv[2];if(target!=="data/challenger-v3-evaluation.json")throw Error("invalid_output");
 const out=await run(archiveFrom(process.env));fs.writeFileSync(target,JSON.stringify(out)+"\n");
 const brief=s=>s&&{cut:s.cut,rows:s.rows,slates:s.holdoutSlates,models:Object.fromEntries(Object.entries(s.models).map(([k,v])=>[k,{n:v.n,hit:v.hitRate,brier:v.brier,logLoss:v.logLoss,ece:v.ece}])),
  v3VsFrozen:s.v3VsFrozen,v3VsV2:s.v3VsV2,anchored:s.v3AnchoredVsV3,markets:s.v3.markets,ablation:s.v3.ablation,calibration:s.v3.calibration,anchoring:s.v3.anchoring,mismatch:s.v3.trainingLiveMismatch,coverage:s.v3.featureCoverage};
 console.log(JSON.stringify({development:brief(out.development),reserve:out.reserve&&{status:out.reserve.status,...brief(out.reserve)}}));
})().catch(e=>{console.error(JSON.stringify({status:"challenger_v3_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={run,revision};
