"use strict";
// Runs full-context challenger v2 against the frozen revision on the same graded forecasts and archived finals.
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {readGrades,finalsAsOfEachFreeze,attachSpecialTeams}=require("./evaluate-model-challengers.cjs");
const {history}=require("./morning-paper-research.cjs");
const {evaluateV2,validatePublic,V2_FILES}=require("../src/challenger-v2-evaluation.cjs");
const {withReuse}=require("../src/evaluation-reuse.cjs");
async function run(a,{now=()=>new Date(),lookbackDays=45,root=path.join(__dirname,"..")}={}){
 const t=Date.parse(now().toISOString()),at=new Date(t).toISOString();
 const {grades,docs}=await readGrades(a,t,lookbackDays);if(!docs)throw Error("no_settlement_archive");
 const finals=finalsAsOfEachFreeze(root,grades,at,history);await attachSpecialTeams(a,finals,at);
 const sha=require("node:crypto").createHash("sha256").update(Buffer.concat(V2_FILES.map(f=>fs.readFileSync(path.join(root,f))))).digest("hex").slice(0,16);
 const reg=JSON.parse(fs.readFileSync(path.join(root,"config/challenger-v2-reserve.json"),"utf8"));
 const out=withReuse(()=>evaluateV2(grades,finals,{generatedAt:at,reserve:{opensFrom:reg.opensFrom,frozenRevision:reg.frozenRevision,currentRevision:sha}}));
 out.sources={settlementDocuments:docs,lookbackDays,officialFinals:finals.length};
 validatePublic(out);return out;
}
if(require.main===module)(async()=>{
 const target=process.argv[2];if(target!=="data/challenger-v2-evaluation.json")throw Error("invalid_output");
 const out=await run(archiveFrom(process.env));fs.writeFileSync(target,JSON.stringify(out)+"\n");
 const brief=s=>s&&{cut:s.cut,rows:s.rows,slates:s.holdoutSlates,paired:Object.fromEntries(Object.entries(s.paired).map(([k,v])=>[k,{n:v.n,hit:v.hitRate,brier:v.brier,logLoss:v.logLoss,ece:v.ece}])),
  v2VsFrozen:s.v2VsFrozen,anchored:s.v2AnchoredVsFrozenAnchored,venue:s.v2.featureCoverage?.venue,h2h:s.v2.featureCoverage?.h2h,ablation:s.v2.ablation,calibration:s.v2.calibration};
 console.log(JSON.stringify({development:brief(out.development),reserve:out.reserve&&{status:out.reserve.status,...brief(out.reserve)}}));
})().catch(e=>{console.error(JSON.stringify({status:"challenger_v2_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={run};
