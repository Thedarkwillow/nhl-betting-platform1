"use strict";
const fs=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {load}=require("./publish-paper-grade-performance.cjs");
const {readSnapshots}=require("./challenger-pregame-snapshot.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const Q=require("../src/model-qualification.cjs");
async function run(a){
 const {rows,t}=await load(a,{lookbackDays:45}),snaps=[];
 for(let i=0;i<=45;i++){const d=dayClock(t-i*86400000).date;if(d<"2026-12-10")break;snaps.push(...await readSnapshots(a,d));}
 const slices=Q.evaluate(snaps,rows);
 // Esports title-specific models: separate archives and graders, research-only (no frozen esports reserve).
 let esports;try{esports=await require("./esports-qualification-reader.cjs").run(a,{now:t});}catch(e){esports={researchOnly:true,status:"esports_reader_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified"};}
 return {kind:"public_model_qualification_v1",generatedAt:new Date(t).toISOString(),researchOnly:true,modelApproved:false,gates:Q.GATES,
  rule:"Each (model revision, platform, tier, sport, market) qualifies independently, only from predictions archived before games (challenger-pregame-v1) and graded independently. No hit-probability thresholds; payouts collected but not used.",
  snapshots:snaps.length,qualifiedSlices:slices.filter(s=>s.qualified).length,rejected:slices.rejected,slices,esports};
}
module.exports={run};
if(require.main===module)(async()=>{const out=process.argv[2];if(out!=="data/model-qualification.json")throw Error("invalid_output");
 const r=await run(archiveFrom(process.env));if(/"(playerId|eventId|offerId|player)"/.test(JSON.stringify(r)))throw Error("qualification_contract");
 fs.writeFileSync(out,JSON.stringify(r)+"\n");console.log(JSON.stringify({snapshots:r.snapshots,slices:r.slices.length,qualifiedSlices:r.qualifiedSlices,rejected:r.rejected,esports:{coverage:r.esports?.coverage,status:r.esports?.status,slices:r.esports?.slices?.length},top:r.slices.slice(0,5)}));
})().catch(e=>{console.error(JSON.stringify({status:"model_qualification_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
