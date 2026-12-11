"use strict";
// Counts-only join diagnostics for the V1-V5 qualification report. For each sport|platform|tier it explains why
// archived pregame snapshot rows did or did not reach the evaluator, and how many independently graded settlement
// rows (on or after the first snapshot date) have no archived pregame prediction at all. It applies exactly the
// evaluator's join key ([platform, offerId, asOf]) and its 15-minute readback guard; it never changes a result.
const dt=Date.parse;
const k3=r=>JSON.stringify([r.platform,r.offerId,r.asOf]);
function coverage(snapshots,grades,{since="2026-12-10"}={}){
 const g=new Map();for(const r of grades)g.set(k3(r),r);
 const out={},bucket=(x)=>{const k=[x.sport??"unknown",x.platform??"unknown",x.tier??"standard"].join("|");
  return out[k]??={snapshotRows:0,lateReadback:0,noSettlement:0,pending:0,void:0,push:0,missingBaseline:0,joined:0,gradedWithoutSnapshot:0};};
 const seen=new Set(),snapped=new Set();
 for(const s of snapshots)for(const x of s.rows??[]){const k=k3(x);snapped.add(k);if(seen.has(k))continue;seen.add(k);
  const b=bucket(x);b.snapshotRows++;
  if(!(dt(s.readbackAt)<dt(x.startAt)-15*60000)){b.lateReadback++;continue;}
  const r=g.get(k);if(!r){b.noSettlement++;continue;}
  if(r.outcome==="pending"){b.pending++;continue;}if(r.outcome==="void"){b.void++;continue;}if(r.outcome==="push"){b.push++;continue;}
  if(!["higher","lower"].includes(r.outcome)){b.noSettlement++;continue;}
  if(!(r.baseline&&(r.baseline.higher+r.baseline.lower)>0)){b.missingBaseline++;continue;}
  b.joined++;}
 for(const r of grades){if(!["higher","lower"].includes(r.outcome)||String(r.asOf).slice(0,10)<since||snapped.has(k3(r)))continue;bucket(r).gradedWithoutSnapshot++;}
 return Object.fromEntries(Object.entries(out).sort(([a],[b])=>a.localeCompare(b)));
}
module.exports={coverage};
