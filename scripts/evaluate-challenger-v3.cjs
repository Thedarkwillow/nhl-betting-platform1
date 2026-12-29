"use strict";
// Runs challenger v3 against the frozen v1 and v2 revisions on the same graded forecasts and archived finals.
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {readGrades,finalsAsOfEachFreeze,attachSpecialTeams}=require("./evaluate-model-challengers.cjs");
const {history}=require("./morning-paper-research.cjs");
const {evaluateV3,validatePublic,V3_FILES}=require("../src/challenger-v3-evaluation.cjs");
const {phaseOptions}=require("../src/challenger-split-parts.cjs");
const {withAblationGroups,shareGroups}=require("../src/ablation-skip.cjs");
const {withReuse}=require("../src/evaluation-reuse.cjs");
const revision=(root=path.join(__dirname,".."))=>require("node:crypto").createHash("sha256").update(Buffer.concat(V3_FILES.map(f=>fs.readFileSync(path.join(root,f))))).digest("hex").slice(0,16);
const stage=(name,t0,extra={})=>{if(!process.env.NODE_TEST_CONTEXT)console.error(JSON.stringify({stage:name,seconds:Math.round((Date.now()-t0)/1000),...extra}));return Date.now();};
// Every archive read of the report, as plain data (see evaluate-challenger-v4.cjs). Only standard-tier grades are scored.
async function loadInputs(a,{now=()=>new Date(),lookbackDays=45,root=path.join(__dirname,"..")}={}){
 const t=Date.parse(now().toISOString()),at=new Date(t).toISOString();let t0=Date.now();
 const {grades,docs}=await readGrades(a,t,lookbackDays);if(!docs)throw Error("no_settlement_archive");t0=stage("read_grades",t0,{grades:grades.length,docs});
 const finals=finalsAsOfEachFreeze(root,grades,at,history);await attachSpecialTeams(a,finals,at);stage("finals",t0,{finals:finals.length});
 return {header:{generatedAt:at,sources:{settlementDocuments:docs,lookbackDays,officialFinals:finals.length}},grades:grades.filter(g=>g?.tier==="standard"),finals};
}
// phase null = the whole report; "development" or "reserve" = one split of it (see src/challenger-split-parts.cjs).
// share [i,n] = refit only that share of v3's ablation groups; null = all of them.
function evaluateInputs(input,{root=path.join(__dirname,".."),phase=null,share=null,skipDiscarded=true,reuse=true}={}){
 const t0=Date.now(),reg=JSON.parse(fs.readFileSync(path.join(root,"config/challenger-v3-reserve.json"),"utf8"));
 // Only v3's own ablation table is published. The older models' tables are discarded, so their refits are skipped.
 const out=withAblationGroups({...(skipDiscarded?{v1:[],v2:[]}:{}),...(share?{v3:shareGroups("v3",share)}:{})},()=>(reuse?withReuse:f=>f())(()=>evaluateV3(input.grades,input.finals,phaseOptions({generatedAt:input.header.generatedAt,reserve:{opensFrom:reg.opensFrom,frozenRevision:reg.frozenRevision,currentRevision:revision(root)}},phase))));
 stage("evaluate"+(phase?"_"+phase:""),t0);
 out.sources=input.header.sources;validatePublic(out);return out;
}
async function run(a,opts={}){return evaluateInputs(await loadInputs(a,opts),{root:opts.root});}
const brief=out=>{
 const one=s=>s&&{cut:s.cut,rows:s.rows,slates:s.holdoutSlates,models:Object.fromEntries(Object.entries(s.models).map(([k,v])=>[k,{n:v.n,hit:v.hitRate,brier:v.brier,logLoss:v.logLoss,ece:v.ece}])),
  v3VsFrozen:s.v3VsFrozen,v3VsV2:s.v3VsV2,anchored:s.v3AnchoredVsV3,markets:s.v3.markets,ablation:s.v3.ablation,calibration:s.v3.calibration,anchoring:s.v3.anchoring,mismatch:s.v3.trainingLiveMismatch,coverage:s.v3.featureCoverage};
 return {development:one(out.development),reserve:out.reserve&&{status:out.reserve.status,...one(out.reserve)}};
};
if(require.main===module)(async()=>{
 const target=process.argv[2];if(target!=="data/challenger-v3-evaluation.json")throw Error("invalid_output");
 const out=await run(archiveFrom(process.env));fs.writeFileSync(target,JSON.stringify(out)+"\n");
 console.log(JSON.stringify(brief(out)));
})().catch(e=>{console.error(JSON.stringify({status:"challenger_v3_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={run,revision,loadInputs,evaluateInputs,brief};
