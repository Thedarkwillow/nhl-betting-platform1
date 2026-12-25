"use strict";
// Bounded public form of the per-slice qualification report. The complete report is archived first (immutable, read
// back and digest-checked by the caller); only then may research detail be left out of the public copy.
// Gates, rejections, tier rollup and every evaluated slice are never trimmed: if those alone do not fit, this throws.
const {createHash}=require("node:crypto");
const TARGET_BYTES=7e6; // publisher limit is 8e6; the difference absorbs growth between runs
const encode=x=>Buffer.from(JSON.stringify(x)+"\n");
const without=(o,k)=>{const {[k]:_,...rest}=o;return rest;};
const groups=(r,section,fn)=>Array.isArray(r[section]?.groups)?{...r,[section]:{...r[section],groups:r[section].groups.map(fn)}}:r;
// Least-read detail first. Each stage removes one named field and leaves the counts beside it.
const STAGES=[
 ["v4V5ConfidenceAudit market-level bands",r=>groups(r,"v4V5ConfidenceAudit",g=>g.market===null?g:without(g,"bands"))],
 ["standardConfidenceBands bands",r=>groups(r,"standardConfidenceBands",g=>without(g,"bands"))],
 ["v4V5ConfidenceAudit market-level factors",r=>groups(r,"v4V5ConfidenceAudit",g=>g.market===null||!g.live?g:{...g,live:without(g.live,"factors")})],
 ["v5AdvancedResearch results",r=>Array.isArray(r.v5AdvancedResearch?.results)?{...r,v5AdvancedResearch:{...without(r.v5AdvancedResearch,"results"),resultCount:r.v5AdvancedResearch.results.length}}:r],
 ["v1V5PairedResearch groups",r=>Array.isArray(r.v1V5PairedResearch?.groups)?{...r,v1V5PairedResearch:{...without(r.v1V5PairedResearch,"groups"),groupCount:r.v1V5PairedResearch.groups.length}}:r],
 ["offeredSideTierAudit groups",r=>Array.isArray(r.offeredSideTierAudit?.groups)?{...r,offeredSideTierAudit:{...without(r.offeredSideTierAudit,"groups"),groupCount:r.offeredSideTierAudit.groups.length}}:r]
];
// One line per statistically qualified slice: exact identity, the side actually offered and calibration standing.
// Descriptive only; it repeats values from `slices` and decides nothing.
function qualifiedIndex(slices){
 return slices.filter(s=>s.qualified===true).map(s=>({model:s.model,modelRevision:s.modelRevision,sport:s.sport,platform:s.platform,tier:s.tier,market:s.market,
  rows:s.rows,slates:s.slates,settledSlates:s.settledSlates??null,qualifiedOnSettledSlates:s.qualifiedOnSettledSlates??null,beatsNeutral:s.beatsNeutral??null,offeredLean:s.offeredLean??null,
  independentCalibrationStatus:s.independentCalibration?.status??"unavailable",calibrationHeldOut:s.independentCalibration?.heldOut??null,
  calibratedProbabilityApproved:false}));
}
function archiveKey(report,sha256){return "morning/model-qualification-v1/"+report.generatedAt.slice(0,10)+"/"+sha256+".json";}
function fullDocument(report){const bytes=encode(report),sha256=createHash("sha256").update(bytes).digest("hex");return {bytes,sha256,key:archiveKey(report,sha256)};}
function compact(report,full,{target=TARGET_BYTES}={}){
 const omitted=[],finish=r=>({...r,qualifiedIndex:qualifiedIndex(report.slices),
  fullReport:{archived:true,sha256:full.sha256,bytes:full.bytes.length,omittedFromPublicCopy:[...omitted]}});
 let current=report,out=finish(current);
 for(const [name,fn] of STAGES){
  if(encode(out).length<=target)return out;
  const next=fn(current);if(next===current)continue;
  current=next;omitted.push(name);out=finish(current);
 }
 if(encode(out).length>target)throw Error("qualification_public_size");
 return out;
}
module.exports={compact,fullDocument,qualifiedIndex,encode,TARGET_BYTES,STAGES};
