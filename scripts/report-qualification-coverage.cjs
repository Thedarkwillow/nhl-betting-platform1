"use strict";
// Counts-only evidence for the qualification joins: traditional V1-V5 snapshot/settlement coverage by
// sport|platform|tier, and title-specific esports evaluation (COD, Valorant, Dota 2). Reads the restricted archive
// only; writes nothing to it. No network beyond the archive, no paid calls, no names or identifiers printed.
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {load}=require("./publish-paper-grade-performance.cjs");
const {readSnapshots}=require("./challenger-pregame-snapshot.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {coverage}=require("../src/qualification-coverage.cjs");
const E=require("../src/esports-qualification.cjs");
async function run(a,{now=Date.now()}={}){
 const {rows,t}=await load(a,{lookbackDays:45,now:()=>new Date(now)}),snaps=[];
 for(let i=0;i<=45;i++){const d=dayClock(t-i*86400000).date;if(d<"2026-12-10")break;snaps.push(...await readSnapshots(a,d));}
 const esports=await E.run(a,{now});
 return {kind:"public_qualification_coverage_v1",generatedAt:new Date(t).toISOString(),researchOnly:true,modelApproved:false,
  traditional:{snapshots:snaps.length,snapshotsByDate:snaps.reduce((s,x)=>{const d=String(x.readbackAt).slice(0,10);s[d]=(s[d]??0)+1;return s;},{}),coverage:coverage(snaps,rows)},
  esports:{coverage:esports.coverage,notIntegrated:esports.notIntegrated,slices:esports.slices}};
}
module.exports={run};
if(require.main===module)(async()=>{const r=await run(archiveFrom(process.env));const s=JSON.stringify(r);
 if(/"(playerId|eventId|offerId|offerKey|player|accountId)"/.test(s))throw Error("coverage_contract");
 if(process.argv[2]){if(process.argv[2]!=="data/qualification-coverage.json")throw Error("invalid_output");require("node:fs").writeFileSync(process.argv[2],s+"\n");}
 console.log(JSON.stringify(r,null,1));
})().catch(e=>{console.error(JSON.stringify({status:"qualification_coverage_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
