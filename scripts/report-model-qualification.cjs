"use strict";
const fs=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {load}=require("./publish-paper-grade-performance.cjs");
const {readSnapshots}=require("./challenger-pregame-snapshot.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const Q=require("../src/model-qualification.cjs");
async function run(a,{now=()=>new Date()}={}){
 const t=Date.parse(now().toISOString()),snaps=[];let rescoreDocs=0;
 for(let i=0;i<=45;i++){const d=dayClock(t-i*86400000).date;if(d<"2026-12-10")break;snaps.push(...await readSnapshots(a,d));
  // Near-game V5 rescores (development, own model label v5_pregame; never qualify).
  try{const r=await require("./v5-pregame-rescore.cjs").readRescores(a,d);rescoreDocs+=r.length;snaps.push(...r);}catch{}}
 // Only the qualification consumer requests bounded historical discovery, using the exact already
 // read-back snapshots rather than re-collecting source offers. Other paper reports keep their existing read budget.
 const historicalTargets=snaps.flatMap(s=>s.rows.filter(x=>!x.secondarySource&&Date.parse(x.asOf)<=Date.parse(s.readbackAt)&&
  Date.parse(s.readbackAt)<Date.parse(x.startAt)-15*60000));
 const {rows,conflictedRows,sources:gradeSources}=await load(a,{now:()=>new Date(t),lookbackDays:45,historicalTargets});
 rows.push(...conflictedRows);
 // Separate labelled slice: PrizePicks-labelled NBA Odds API thresholds, graded here from official NBA finals with the
 // same grade() as the paper chain. Never mixed with native offers (distinct platform label and offer keys).
 const OT=require("../src/odds-threshold-slice.cjs"),{readLedger}=require("./grade-odds-threshold-ledger.cjs");let secondary={ledgerRows:0,offers:0,graded:0};
 try{const lr=[];for(let i=0;i<=45;i++){const d=dayClock(t-i*86400000).date;if(d<"2026-12-10")break;for(const slot of ["06","09"])lr.push(...(await readLedger(a,d,slot)).rows);}
  const offers=OT.offers(lr);secondary={ledgerRows:lr.length,offers:offers.length,graded:0};
  if(offers.length){const {history}=require("./morning-paper-research.cjs"),finals=history(require("./build-current-prop-nfl-rush-context.cjs").ROOT,new Date(t).toISOString(),{sport:"NBA"});
   const g=require("../src/morning-paper-calibration.cjs").grade({rows:offers},finals,new Date(t).toISOString());secondary.graded=g.filter(r=>r.outcome!=="pending").length;rows.push(...g);}}
 catch(e){secondary.status="secondary_grading_failed";secondary.reason=/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified";}
 const slices=Q.evaluate(snaps,rows,{now:t}),standardConfidenceBands=Q.pairedStandardBands(snaps,rows),v4V5ConfidenceAudit=require("../src/v5-confidence-audit.cjs").audit(snaps,rows);
 // Esports title-specific models: separate archives and graders, research-only (no frozen esports reserve).
 let esports;try{esports=await require("./esports-qualification-reader.cjs").run(a,{now:t});}catch(e){esports={researchOnly:true,status:"esports_reader_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified"};}
 return {kind:"public_model_qualification_v1",generatedAt:new Date(t).toISOString(),researchOnly:true,modelApproved:false,gates:Q.GATES,
  rule:"Each (model revision, platform, tier, sport, market) qualifies independently, only from predictions archived before games (challenger-pregame-v1) and graded independently. No hit-probability thresholds; payouts collected but not used.",
  independentlyCalibratedSlices:0,calibrationResearch:{slicesWithHoldout:slices.filter(s=>s.independentCalibration?.heldOut.rows>0).length,slicesWithCandidateFit:slices.filter(s=>s.independentCalibration?.prospectiveFit).length,slicesAwaitingReview:slices.filter(s=>s.independentCalibration?.status==="independent_review_required").length,approved:false},
  snapshots:snaps.length-rescoreDocs,v5PregameRescores:rescoreDocs,qualifiedSlices:slices.filter(s=>s.qualified).length,rejected:slices.rejected,byTier:Q.rollup(slices),slices,gradeSources,standardConfidenceBands,v4V5ConfidenceAudit,esports,secondaryOddsApi:{platform:OT.PLATFORM,separateSlice:true,nativeOffersVerified:false,...secondary}};
}
module.exports={run};
if(require.main===module)(async()=>{const out=process.argv[2];if(out!=="data/model-qualification.json")throw Error("invalid_output");
 const r=await run(archiveFrom(process.env));if(/"(playerId|eventId|offerId|player)"/.test(JSON.stringify(r)))throw Error("qualification_contract");
 fs.writeFileSync(out,JSON.stringify(r)+"\n");console.log(JSON.stringify({snapshots:r.snapshots,slices:r.slices.length,qualifiedSlices:r.qualifiedSlices,rejected:r.rejected,esports:{coverage:r.esports?.coverage,status:r.esports?.status,slices:r.esports?.slices?.length},top:r.slices.slice(0,5)}));
})().catch(e=>{console.error(JSON.stringify({status:"model_qualification_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});



