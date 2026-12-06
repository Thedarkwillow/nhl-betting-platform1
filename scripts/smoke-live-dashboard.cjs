"use strict";
const assert=require("node:assert/strict");
const ROOT="https://thedarkwillow.github.io/nhl-betting-platform1/";
const RETRY_HTTP=new Set([408,429,500,502,503,504]);
function isTransientFetch(error){
 return ['TimeoutError','AbortError'].includes(error?.name)||
  ['ECONNRESET','ECONNREFUSED','ETIMEDOUT','EAI_AGAIN','UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT'].includes(error?.cause?.code);
}
async function get(url,{client=fetch,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),
 warn=message=>console.warn(message)}={}){
 for(let attempt=1;;attempt++){
  let response,error;
  try{response=await client(url,{headers:{"Cache-Control":"no-cache"},signal:AbortSignal.timeout(8000)});}
  catch(e){error=e;}
  if(response?.status===200)return response;
  if(response)await response.body?.cancel().catch(()=>{});
  if(attempt===3||!(response?RETRY_HTTP.has(response.status):isTransientFetch(error))){
   if(error)throw new Error("Public NHL website unavailable: "+url,{cause:error});
   assert.equal(response.status,200,"Public NHL website unavailable: "+url+" HTTP "+response.status);
  }
  warn("Retrying deployed resource after "+(response?"HTTP "+response.status:error.cause?.code||error.name)+" (attempt "+attempt+"): "+url);
  await wait(attempt*1000);
 }
}
async function main(){
 const html=await (await get(ROOT+"?smoke="+Date.now())).text();
 for(const id of ["today","slips","results","featuredProps","props",
  "lineupPicks","lineupStatus","prospectiveAudit","boardMode","boardNotice",
  "rebuildLineup","resetLineup","lineupSwapPanel","lineupSwapOption","applyLineupSwap",
  "saveLineupDraft","restoreLineupDraft","clearLineupDraft","lineupFeedback",
  "accuracyEvidenceContent","accuracyEvidenceStatus","refreshAccuracyEvidence"])
  assert.ok(html.includes('id="'+id+'"'),"Missing NHL customer dashboard component: "+id);
 for(const term of ["Everything behind the model","MoneyPuck","modelComparison",
  "distributionResearch","researchDrawer","stable-shrink-v2"])
  assert.ok(!html.includes(term),"Internal methodology visible on NHL public site: "+term);
 for(const fn of ["currentBoardIsFresh","isCurrentOffer"])
  assert.ok(html.includes("function "+fn+"("),"Missing live source safety check "+fn);
 assert.ok(html.includes('src="./assets/lineup-workspace.js"'),"Missing interactive editor script reference");
 const editor=await (await get(ROOT+"assets/lineup-workspace.js?smoke="+Date.now())).text();
 for(const required of ["function eligible(","function build(","function swapOptions(",
  "function addSelection(","function createDraft(","function restoreDraft("])
  assert.ok(editor.includes(required),"Deployed research editor missing safeguard: "+required);
 assert.ok(html.includes('id="independent-research"')&&html.includes('src="./assets/independent-research.js"'),"Missing Independent Research Desk");
 for(const form of ["ev","paired","middle","payout"])assert.ok(html.includes('data-research-calc="'+form+'"'),"Missing manual calculator "+form);
 const research=await (await get(ROOT+"assets/independent-research.js?smoke="+Date.now())).text();
 assert.ok(research.includes("function fairEstimate(")&&research.includes("originalOffersFromPartnerSourceNotVerifiedPrizePicksApp"),"Missing independent research safeguards");
 assert.ok(html.includes('id="rp-player-history"')&&html.includes('src="./assets/independent-player-history.js"'),"Missing local player history tool");
 const history=await (await get(ROOT+"assets/independent-player-history.js?smoke="+Date.now())).text();
 assert.ok(history.includes("function summarize(")&&history.includes("finalAt"),"Missing player history scope safeguards");
 const passing=await (await get(ROOT+"data/independent-nfl-passing-history.json?smoke="+Date.now())).json();
 assert.equal(passing.source,"nflverse · 2026 archived games");
 assert.ok(passing.rows.length>100&&passing.rows.every(r=>r.sport==="NFL"&&r.market==="Passing yards"&&r.availableAt===passing.observedAt),"Missing scoped archived passing evidence");
 for(const [market,label] of Object.entries({receiving:'Receiving yards',rushing:'Rushing yards',kicking:'Kicking points'})){
  const packet=await (await get(ROOT+'data/independent-nfl-'+market+'-history.json?smoke='+Date.now())).json();
  assert.equal(packet.sourceDigest,passing.sourceDigest);
  assert.ok(packet.rows.length>0&&packet.rows.every(r=>r.market===label&&r.availableAt===packet.observedAt),'Invalid NFL '+market+' history');
 }
 const css=await (await get(ROOT+"assets/dashboard.css?smoke="+Date.now())).text();
 for(const pattern of [".featured-grid",".props-data-table",".board-mode",".lineup-row-actions","#lineupFeedback","@media(max-width:680px)"])
  assert.ok(css.includes(pattern),"Missing mobile NHL stylesheet: "+pattern);
 const data=await (await get(ROOT+"data.json?smoke="+Date.now())).json();
 assert.equal(data.schemaVersion,2);
 assert.equal(data.kind,"public_nhl_research_cards_not_internal_model");
 assert.ok(Array.isArray(data.props));assert.ok(Array.isArray(data.featuredIndividualProps));
 assert.equal(data.performance.modelCalibrated,false);
 assert.equal(data.performance.payoutAdjustedReturnVerified,false);
 assert.equal(data.performance.originalPlatformSettlementVerified,false);
 if(data.performance.gradedProspectivePicks===0)
  assert.equal(data.performance.verifiedProspectiveHitRate,null);
 for(const key of ["historicalModelResearch","distributionResearch",
  "approvedSourceResearch","matchupResearch","prospectiveResearchAudit"])
  assert.equal(data[key],undefined,"Internal research disclosure on public dashboard: "+key);
 const accuracy=await (await get(ROOT+"data/accuracy-platform-evidence.json?smoke="+Date.now())).json();
 assert.equal(accuracy.kind,"public_six_priority_accuracy_platform_evidence_desk_v1");
 assert.equal(accuracy.schemaVersion,1);
 assert.equal(accuracy.privatePlayerRowsExposed,0);
 assert.equal(accuracy.automaticWagers,0);
 assert.equal(accuracy.providerProof.authenticatedPayoutEV,null);
 assert.equal(accuracy.noActualPlatformSettlementClaim,true);
 const verifiedScript=await (await get(ROOT+"assets/accuracy-platform-evidence.js?smoke="+Date.now())).text();
 assert.ok(verifiedScript.includes("public_six_priority_accuracy_platform_evidence_desk_v1"));
 // Deployed graded-performance panels: markup, script, stylesheet and published research-only data.
 for(const id of ["paperGradePerformance","nbaSecondaryPerformance"])assert.ok(html.includes('id="'+id+'"'),"Missing deployed performance panel: "+id);
 assert.ok(html.includes('src="./assets/paper-grade-performance-panel.js"'),"Missing performance panel script reference");
 const panel=await (await get(ROOT+"assets/paper-grade-performance-panel.js?smoke="+Date.now())).text();
 assert.ok(panel.includes("nba-secondary-threshold-performance")&&panel.includes("overallExcludingDemons"),"Deployed performance panel is stale");
 const perfRes=await get(ROOT+"data/paper-grade-performance.json?smoke="+Date.now()),perf=await perfRes.json();
 assert.equal(perf.kind,"public_paper_grade_performance_v1");assert.equal(perf.modelApproved,false);assert.equal(perf.calibrated,false);assert.equal(perf.paidRequests,0);
 console.log(JSON.stringify({status:"live_public_dashboard_verified",performanceUniqueForecasts:perf.deduplication?.uniqueForecasts,
  schemaVersion:data.schemaVersion,tracked:data.performance.gradedProspectivePicks,
  featured:data.featuredIndividualProps.length,props:data.props.length,
  interactiveLineupBuilderPublished:true,privateMethodologyPublished:false}));
}
module.exports={get};
if(require.main===module)main().catch(e=>{console.error("NHL deployed site smoke failed:",e.message);process.exitCode=1});
