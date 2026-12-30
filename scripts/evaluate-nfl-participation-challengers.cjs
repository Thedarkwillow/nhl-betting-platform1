"use strict";
// Licence-separated NFL research lane: rescoring graded forecasts with FTN participation snap counts (CC BY-SA 4.0,
// "FTN Data via nflverse"). Participation stays in the runner's temporary directory; results go only to restricted R2.
// Logs aggregate metrics only. Never feeds the public evaluation or production models.
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const {history}=require("./morning-paper-research.cjs");
const {evaluate}=require("../src/model-challenger-evaluation.cjs");
const {readGrades,finalsAsOfEachFreeze}=require("./evaluate-model-challengers.cjs");
const {ATTRIBUTION}=require("./aggregate-nfl-participation.cjs");
const LAG_DAYS=7;
// Participation files carry no publication clock, so a game's counts are treated as available 7 days after kickoff.
function attachSnaps(finals,agg){
 let attached=0;
 for(const v of finals){if(v.sport!=="NFL")continue;const g=agg.games?.[v.eventId],p=g?.players?.[v.playerId];
  if(!p)continue;const teamPlays=g.teams?.[p.team];if(!(teamPlays>0))continue;
  // Available no earlier than the verified upload of the file version used, and never before kickoff + 7 days.
  const lag=Date.parse(v.startAt)+LAG_DAYS*86400000,up=Date.parse(g.uploadedAt);if(!Number.isFinite(up))continue;
  v.snaps={player:p.snaps,teamPlays,season:Number(String(v.eventId).slice(0,4)),availableAt:new Date(Math.max(lag,up)).toISOString()};attached++;}
 return attached;
}
// This job scores NFL only, so other sports' rows are released after the read. Every sport's freeze clocks are kept: they
// choose the history snapshots, which decide when each final counts as available.
async function nflGrades(a,at,read=readGrades){
 const {grades,docs}=await read(a,Date.parse(at),45);
 return {docs,clocks:grades.map(g=>({asOf:g?.asOf})),grades:grades.filter(g=>g?.sport==="NFL")};
}
// NFL history only, without keeping the source files between snapshots (same rows; 0.1 GB live instead of 2.6 GB).
const nflHistory=(root,at,o)=>history(root,at,{...o,sport:"NFL",retainFiles:false});
async function run(a,aggPath,{now=()=>new Date(),root=path.join(__dirname,"..")}={}){
 const agg=JSON.parse(fs.readFileSync(aggPath,"utf8"));
 if(agg.kind!=="nfl_participation_snap_aggregate_v1")throw Error("aggregate_contract");
 const at=now().toISOString(),{grades,clocks,docs}=await nflGrades(a,at);
 if(!docs)throw Error("no_settlement_archive");
 const finals=finalsAsOfEachFreeze(root,clocks,at,nflHistory),attached=attachSnaps(finals,agg);
 const e=evaluate(grades,finals,{generatedAt:at});
 const doc={kind:"restricted_nfl_participation_research_v1",generatedAt:at,attribution:ATTRIBUTION,licence:"CC BY-SA 4.0 (FTN participation); CC BY 4.0 (nflverse stats)",
  participationFiles:agg.files,participationUploadedAt:agg.uploaded,availabilityRule:"max(verified release upload clock of the file version used, kickoff + 7 days)",finalsWithSnaps:attached,publication:"restricted; aggregate metrics may be reported, no rows",evaluation:e};
 const key="morning/nfl-participation-research-v1/"+at.slice(0,16).replace(/[:]/g,"")+".json";
 const digest=await immutable(a,key,Buffer.from(JSON.stringify(doc)+"\n"));
 const pick=m=>({n:m?.n,hit:m?.hitRate,brier:m?.brier,vsChampion:m?.vsChampion?{d:m.vsChampion.brierDifference,ci:m.vsChampion.ci95,slates:m.vsChampion.slates}:undefined});
 return {kind:"nfl_participation_research_run_v1",participationFiles:agg.files,participationUploadedAt:agg.uploaded,finalsWithSnaps:attached,rows:e.rows,holdoutSlates:e.holdoutSlates,
  withSnapShareFTN:e.coverage.withSnapShareFTN,ablation:e.ablation?.NFL?.snapShareFTNShrunk??null,
  holdout:Object.fromEntries(["champion","coinFlip","distributionShrunk","workloadShareShrunk","snapShareFTN","snapShareFTNShrunk"].map(k=>[k,pick(e.holdout[k])])),
  objectSha256:digest,attribution:ATTRIBUTION,promotionEligible:false};
}
if(require.main===module)run(archiveFrom(process.env),process.argv[2]).then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error("Participation research stopped safely:",/^[a-z_]+$/.test(e?.message)?e.message:"unclassified");process.exitCode=1;});
module.exports={attachSnaps,nflGrades,nflHistory,run,LAG_DAYS};
