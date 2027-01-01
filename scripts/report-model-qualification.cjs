"use strict";
const fs=require("node:fs");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const {load}=require("./publish-paper-grade-performance.cjs");
const {readSnapshots}=require("./challenger-pregame-snapshot.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const Q=require("../src/model-qualification.cjs");
const P=require("../src/v1-v5-paired-research.cjs"),C=require("../src/qualification-public-report.cjs"),{isPostseasonRow}=require("../src/nfl-postseason.cjs");
// V1-V5 on identical original-snapshot offers (research only). A production-size synthetic audit (31 snapshots, 263k
// rows) held about 600 MB, so it runs only with that much heap free; it must never cost the qualification report itself.
const PAIRED_HEAP_BYTES=1.2e9;
function collectGarbage(){try{const v8=require("node:v8");v8.setFlagsFromString("--expose-gc");require("node:vm").runInNewContext("gc")();}catch{}}
const heapAvailable=()=>require("node:v8").getHeapStatistics().total_available_size;
// Free heap in MiB when optional research may run, else null (after one garbage collection attempt).
function researchHeap({available=heapAvailable,collect=collectGarbage}={}){
 if(available()<PAIRED_HEAP_BYTES)collect();
 const bytes=available();return {ok:bytes>=PAIRED_HEAP_BYTES,availableHeapMiB:Math.floor(bytes/1048576)};
}
function pairedCohort(snaps,rows,{audit=P.audit,...heap}={}){
 const {ok,availableHeapMiB}=researchHeap(heap),held=status=>({kind:"public_v1_v5_common_snapshot_research_v1",researchOnly:true,modelApproved:false,status,availableHeapMiB,groups:[]});
 if(!ok)return held("skipped_insufficient_heap");
 try{return {...audit(snaps,rows),status:"complete",availableHeapMiB};}catch{return held("paired_research_failed");}
}
// Prior-profile factor research (#1357): reuses the loaded snapshots and grades and reads only the restricted feature
// sidecars, from the first possible capture day and under a read cap. The reader fails closed at the cap.
// Every capture replays the same hourly team indexes and digest-named packets, and none of those keys is ever rewritten, so
// one report downloads each once. PROFILE_MAX_READS bounds real downloads; PROFILE_MAX_REQUESTS is the reader's own cap,
// which also counts requests answered from this copy.
const PROFILE_FIRST_DAY="2026-12-21",PROFILE_MAX_READS=2000,PROFILE_MAX_REQUESTS=12000,PROFILE_KEPT_BYTES=32e6;
function readOnce(a,{maxReads=PROFILE_MAX_READS,keptBytes=PROFILE_KEPT_BYTES}={}){
 const kept=new Map(),stats={downloads:0};let bytes=0;
 return {stats,read:async(key,options)=>{
  if(kept.has(key)){const b=kept.get(key);kept.delete(key);kept.set(key,b);if(b===null&&!options?.missingOk)throw Error("r2_read_denied");return b;}
  if(stats.downloads>=maxReads)throw Error("profile_fit_read_budget");
  stats.downloads++;const b=await a.read(key,options)??null,size=b?.length??0;
  if(size<=keptBytes){
   kept.set(key,b);bytes+=size;
   // Oldest use first; a known-missing key costs nothing and stays.
   if(bytes>keptBytes)for(const [k,v] of kept){if(bytes<=keptBytes)break;if(v===null||k===key)continue;kept.delete(k);bytes-=v.length;}
  }
  return b;
 }};
}
async function profileResearch(a,snaps,rows,t,{reader=require("./v5-prior-profile-fit-research.cjs").run,...heap}={}){
 const {ok,availableHeapMiB}=researchHeap(heap),held=status=>({kind:"v5_prior_profile_factor_research_v1",researchOnly:true,modelApproved:false,status,availableHeapMiB,maxReads:PROFILE_MAX_REQUESTS,maxDownloads:PROFILE_MAX_READS,results:[]});
 const days=Math.min(46,Math.floor(t/86400000)-Date.parse(PROFILE_FIRST_DAY)/86400000+1);
 if(days<1)return held("before_first_capture");
 if(!ok)return held("skipped_insufficient_heap");
 const once=readOnce(a);
 try{return {...await reader(once,snaps,rows,{now:t,days,maxReads:PROFILE_MAX_REQUESTS}),availableHeapMiB,maxReads:PROFILE_MAX_REQUESTS,downloads:once.stats.downloads,maxDownloads:PROFILE_MAX_READS};}catch{return held("profile_research_failed");}
}
// As-issued advanced-context candidates (#1362) on the same loaded snapshots (rescores included) and grades. No archive
// read, no live weight; the audit itself holds when its row or factor budget is exceeded.
function advancedResearch(snaps,rows,t,{audit=require("../src/v5-archived-advanced-fit.cjs").audit,...heap}={}){
 const {ok,availableHeapMiB}=researchHeap(heap),held=status=>({kind:"v5_archived_advanced_factor_research_v1",researchOnly:true,modelApproved:false,status,availableHeapMiB,results:[]});
 if(!ok)return held("skipped_insufficient_heap");
 try{return {...audit(snaps,rows,{now:t}),availableHeapMiB};}catch{return held("advanced_research_failed");}
}
// PrizePicks alternates under the tier of the side actually offered (handoff cg-20261223-qualification-exact-offered-side-tier).
function offeredSideAudit(snaps,rows,{audit=require("../src/offered-side-tier-audit.cjs").audit,...heap}={}){
 const {ok,availableHeapMiB}=researchHeap(heap),held=status=>({kind:"public_offered_side_tier_audit_v1",researchOnly:true,modelApproved:false,status,availableHeapMiB,groups:[]});
 if(!ok)return held("skipped_insufficient_heap");
 try{return {...audit(snaps,rows),status:"complete",availableHeapMiB};}catch{return held("offered_side_audit_failed");}
}
// Keeps only the parts of an archived row's v5Inputs that a section of this report reads (the V4/V5 confidence audit and the
// archived advanced-factor research). Descriptive parts such as researchProfile are most of a scored row's size, and every
// snapshot stays in memory until the report is built. A section that needs another field must add it here.
function trimSnapshot(s){
 for(const x of s.rows??[])if(x.v5Inputs){
  const {advanced,advancedRevision,scoreWithout,abstain,decisionAt,injury,opponent}=x.v5Inputs;
  x.v5Inputs={advanced,advancedRevision,scoreWithout,abstain,decisionAt,injury,opponent};
 }
 return s;
}
// Counts only: enough to attribute the last live phase even if V8 aborts.
function reportPhase(phase,counts={}){
 const m=process.memoryUsage();console.log(JSON.stringify({status:"qualification_phase",phase,elapsedMs:Math.round(process.uptime()*1000),heapUsedMiB:Math.round(m.heapUsed/1048576),rssMiB:Math.round(m.rss/1048576),...counts}));
}
async function run(a,{now=()=>new Date(),phase=()=>{}}={}){
 const t=Date.parse(now().toISOString()),snaps=[],originals=[];let rescoreDocs=0;
 phase("snapshots_start");
 for(let i=0;i<=45;i++){const d=dayClock(t-i*86400000).date;if(d<"2026-12-10")break;const own=(await readSnapshots(a,d)).map(trimSnapshot);snaps.push(...own);originals.push(...own);
  // Near-game V5 rescores (development, own model label v5_pregame; never qualify).
  try{const r=await require("./v5-pregame-rescore.cjs").readRescores(a,d);rescoreDocs+=r.length;snaps.push(...r.map(trimSnapshot));}catch{}
  phase("snapshot_day",{dayIndex:i,originals:originals.length,rescoreDocs});}
 phase("historical_targets_start",{snapshots:snaps.length});
 // Only the qualification consumer requests bounded historical discovery, using the exact already
 // read-back snapshots rather than re-collecting source offers. Other paper reports keep their existing read budget.
 const historicalTargets=snaps.flatMap(s=>s.rows.filter(x=>!x.secondarySource&&Date.parse(x.asOf)<=Date.parse(s.readbackAt)&&
  Date.parse(s.readbackAt)<Date.parse(x.startAt)-15*60000));
 phase("grades_start",{targets:historicalTargets.length});
 const {rows,conflictedRows,sources:gradeSources}=await load(a,{now:()=>new Date(t),lookbackDays:45,historicalTargets,qualificationOnly:true,phase});
 require("../src/settlement-archive.cjs").releaseRows(a);
 rows.push(...conflictedRows);phase("grades_complete",{rows:rows.length,conflicted:conflictedRows.length});
 // Separate labelled slice: PrizePicks-labelled NBA Odds API thresholds, graded here from official NBA finals with the
 // same grade() as the paper chain. Never mixed with native offers (distinct platform label and offer keys).
 const OT=require("../src/odds-threshold-slice.cjs"),{readLedger}=require("./grade-odds-threshold-ledger.cjs");let secondary={ledgerRows:0,offers:0,graded:0};
 phase("secondary_start");
 try{const lr=[];for(let i=0;i<=45;i++){const d=dayClock(t-i*86400000).date;if(d<"2026-12-10")break;for(const slot of ["06","09"])lr.push(...(await readLedger(a,d,slot)).rows);}
  const offers=OT.offers(lr);secondary={ledgerRows:lr.length,offers:offers.length,graded:0};
  if(offers.length){const {history}=require("./morning-paper-research.cjs"),finals=history(require("./build-current-prop-nfl-rush-context.cjs").ROOT,new Date(t).toISOString(),{sport:"NBA"});
   const g=require("../src/morning-paper-calibration.cjs").grade({rows:offers},finals,new Date(t).toISOString());secondary.graded=g.filter(r=>r.outcome!=="pending").length;rows.push(...g);}}
 catch(e){secondary.status="secondary_grading_failed";secondary.reason=/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified";}
 phase("evaluate_start",{rows:rows.length,snapshots:snaps.length});
 const slices=Q.evaluate(snaps,rows,{now:t}),postseason=Q.postseasonReport(snaps,rows,{now:t});
 // Every audit below covers the regular season only, like the slices.
 const regular=rows.some(isPostseasonRow)?rows.filter(r=>!isPostseasonRow(r)):rows;phase("standard_bands_start",{slices:slices.length,postseasonRows:postseason.gradedRows});
 const standardConfidenceBands=Q.pairedStandardBands(snaps,regular);phase("v4_v5_audit_start");
 const v4V5ConfidenceAudit=require("../src/v5-confidence-audit.cjs").audit(snaps,regular);phase("paired_cohort_start");
 // Original snapshots only: near-game rescores carry their own model labels and never enter the common cohort.
 const v1V5PairedResearch=pairedCohort(originals,regular);phase("offered_side_start");
 const offeredSideTierAudit=offeredSideAudit(originals,regular);phase("prior_profile_start");
 const v5PriorProfileResearch=await profileResearch(a,snaps,regular,t);phase("advanced_start");
 const v5AdvancedResearch=advancedResearch(snaps,regular,t);phase("esports_start");
 // Esports title-specific models: separate archives and graders, research-only (no frozen esports reserve).
 let esports;try{esports=await require("./esports-qualification-reader.cjs").run(a,{now:t});}catch(e){esports={researchOnly:true,status:"esports_reader_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified"};}
 phase("report_build",{slices:slices.length});
 return {kind:"public_model_qualification_v1",generatedAt:new Date(t).toISOString(),researchOnly:true,modelApproved:false,gates:Q.GATES,
  rule:"Each (model revision, platform, tier, sport, market) qualifies independently, only from predictions archived before games (challenger-pregame-v1) and graded independently. No hit-probability thresholds. offeredPayout is informational: hit rate times the multiplier Underdog stated for the offered lean, to read against its lowest break-even of about 53.5% a pick. Goblin and Demon payouts are unknown.",
  independentlyCalibratedSlices:0,calibrationResearch:{slicesWithHoldout:slices.filter(s=>s.independentCalibration?.heldOut.rows>0).length,slicesWithCandidateFit:slices.filter(s=>s.independentCalibration?.prospectiveFit).length,slicesAwaitingReview:slices.filter(s=>s.independentCalibration?.status==="independent_review_required").length,approved:false},
  snapshots:snaps.length-rescoreDocs,v5PregameRescores:rescoreDocs,qualifiedSlices:slices.filter(s=>s.qualified).length,qualifiedBeatingNeutral:slices.filter(s=>s.qualified&&s.beatsNeutral===true).length,qualifiedOnSettledSlates:slices.filter(s=>s.qualifiedOnSettledSlates===true).length,rejected:slices.rejected,byTier:Q.rollup(slices),slices,postseason,gradeSources,standardConfidenceBands,v4V5ConfidenceAudit,v1V5PairedResearch,offeredSideTierAudit,v5PriorProfileResearch,v5AdvancedResearch,esports,secondaryOddsApi:{platform:OT.PLATFORM,separateSlice:true,nativeOffersVerified:false,...secondary}};
}
// The complete report is retained immutably before any detail is left out of the public copy. An archive or readback
// failure throws, so nothing is published that claims a retained original.
async function publicCopy(a,report,options){
 const full=C.fullDocument(report);await immutable(a,full.key,full.bytes);
 return C.compact(report,full,options);
}
module.exports={run,trimSnapshot,publicCopy,pairedCohort,offeredSideAudit,profileResearch,readOnce,advancedResearch};
if(require.main===module)(async()=>{const out=process.argv[2];if(out!=="data/model-qualification.json")throw Error("invalid_output");
 const archive=archiveFrom(process.env),r=await run(archive,{phase:reportPhase});reportPhase("identifier_check");if(/"(playerId|eventId|offerId|player)"/.test(JSON.stringify(r)))throw Error("qualification_contract");
 reportPhase("immutable_full_report_start");const published=await publicCopy(archive,r);reportPhase("public_encode_start");const publicBytes=C.encode(published);fs.writeFileSync(out,publicBytes);
 console.log(JSON.stringify({publicBytes:publicBytes.length,fullReport:published.fullReport,snapshots:r.snapshots,slices:r.slices.length,qualifiedSlices:r.qualifiedSlices,qualifiedBeatingNeutral:r.qualifiedBeatingNeutral,qualifiedOnSettledSlates:r.qualifiedOnSettledSlates,rejected:r.rejected,paired:{status:r.v1V5PairedResearch.status,groups:r.v1V5PairedResearch.groups.length,rejected:r.v1V5PairedResearch.rejected,availableHeapMiB:r.v1V5PairedResearch.availableHeapMiB},offeredSides:{status:r.offeredSideTierAudit.status,totals:r.offeredSideTierAudit.totals,excluded:r.offeredSideTierAudit.excluded,groups:r.offeredSideTierAudit.groups.length},priorProfiles:{...r.v5PriorProfileResearch,rule:undefined,factors:undefined,results:r.v5PriorProfileResearch.results?.length??0},advanced:{...r.v5AdvancedResearch,rule:undefined,results:r.v5AdvancedResearch.results.length},esports:{coverage:r.esports?.coverage,status:r.esports?.status,slices:r.esports?.slices?.length},top:r.slices.slice(0,5)}));
})().catch(e=>{console.error(JSON.stringify({status:"model_qualification_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});



