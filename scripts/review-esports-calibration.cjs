"use strict";
// Calibration review of the frozen COD and Valorant forecasts (read-only restricted archive, no external requests, no writes).
// Prints aggregates only. See src/esports-calibration-review.cjs for the fixed method.
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {gradedQueries}=require("./evaluate-esports-edge-challenger.cjs");
const R=require("../src/esports-calibration-review.cjs");
const TITLES=["VALORANT","COD"];
async function run(a,{now=()=>new Date()}={}){
 const results={};
 for(const title of TITLES){const {queries,report}=await gradedQueries(a,title),tiers=[...new Set(queries.map(q=>q.tier))].sort();
  // Tiers are never pooled.
  results[title]={archive:report,byTier:Object.fromEntries(tiers.map(t=>[t,R.review(queries.filter(q=>q.tier===t))]))};}
 const out={kind:R.KIND,generatedAt:now().toISOString(),researchOnly:true,modelApproved:false,promotionEligible:false,paidRequests:0,fixed:R.FIXED,results};
 R.validatePublic(out);return out;
}
if(require.main===module)run(archiveFrom(process.env)).then(x=>console.log(JSON.stringify(x,null,1)))
 .catch(e=>{console.error(JSON.stringify({status:"esports_calibration_review_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={run};
