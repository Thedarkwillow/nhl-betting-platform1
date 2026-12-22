"use strict";
// Counts-only audit of the actual public compact board. It deliberately cannot
// establish private live context or transform a research score into confidence.
const fs=require("node:fs");
const stamp=x=>typeof x==="string"&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN;
const sample=(a,max)=>a===null||Array.isArray(a)&&a.length===2&&a.every(Number.isSafeInteger)&&a[0]>=0&&a[1]>=a[0]&&a[1]<=max;
function audit(doc){
 const t=stamp(doc?.generatedAt);
 if(doc?.kind!=="prop_nexus_shortlist_v1"||doc.platform!=="PrizePicks"||
    doc.researchOnly!==true||doc.calibrated!==false||doc.modelApproved!==false||
    doc.positiveParticipationVerified!==false||doc.liveAvailabilityVerified!==false||
    !Number.isFinite(t)||typeof doc.boardBlob!=="string"||!/^[a-f0-9]{40}$/.test(doc.boardBlob)||
    !Array.isArray(doc.rows)||doc.shortlisted!==doc.rows.length||
    typeof doc.truncated!=="boolean")throw Error("invalid_shortlist");
 const byTier={};
 for(const r of doc.rows){
  if(r.sport!=="NFL")continue;
  const s=stamp(r.gameStartAt),o=stamp(r.observedAt);
  if(!Number.isFinite(s)||!Number.isFinite(o)||o>t||o>=s||
    !["standard","goblin","demon"].includes(r.tier)||
    !["unknown","active","available","probable","questionable","doubtful","out"].includes(r.availability)||
    !sample(r.last10,10)||!sample(r.h2h,100000))throw Error("invalid_nfl_row");
  if(s<=t)continue;
  const c=byTier[r.tier]??={rows:0,unknownPlayerAvailability:0,adverseOrUncertainAvailability:0,
    last10MissingOrIncomplete:0,headToHeadBelowFive:0,positiveParticipationNotVerified:0,
    fullContextNotVerified:0};
  c.rows++;
  if(r.availability==="unknown")c.unknownPlayerAvailability++;
  if(["out","doubtful","questionable","probable"].includes(r.availability))c.adverseOrUncertainAvailability++;
  if(!r.last10||r.last10[1]<10)c.last10MissingOrIncomplete++;
  if(!r.h2h||r.h2h[1]<5)c.headToHeadBelowFive++;
  // Public shortlist explicitly disclaims positive participation and app
  // availability; it does not carry the full set of context evidence.
  c.positiveParticipationNotVerified++;
  c.fullContextNotVerified++;
 }
 return {kind:"nfl_watchlist_public_context_coverage_v1",asOf:doc.generatedAt,
   boardBlob:doc.boardBlob,scope:"upcoming shortlisted NFL rows at generation only",
   truncated:doc.truncated,byTier,researchOnly:true,modelPromoted:false,providerCalls:0};
}
if(require.main===module)console.log(JSON.stringify(audit(JSON.parse(fs.readFileSync(process.argv[2]||"data/prop-nexus-shortlist.json","utf8"))),null,2));
module.exports={audit};
