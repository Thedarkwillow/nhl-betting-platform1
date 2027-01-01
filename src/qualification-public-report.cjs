"use strict";
// Bounded public form of the per-slice qualification report. The complete report is archived first (immutable, read
// back and digest-checked by the caller); only then may research detail be left out of the public copy.
// Gates, rejections, tier rollup and every slice that is frozen, qualified or past the row gate are never trimmed: if
// those alone do not fit, this throws.
const {createHash}=require("node:crypto");
const TARGET_BYTES=7e6; // publisher limit is 8e6; the difference absorbs growth between runs
const encode=x=>Buffer.from(JSON.stringify(x)+"\n");
const without=(o,k)=>{const {[k]:_,...rest}=o;return rest;};
const groups=(r,section,fn)=>Array.isArray(r[section]?.groups)?{...r,[section]:{...r[section],groups:r[section].groups.map(fn)}}:r;
// Most slices repeat the same calibration values. The repeated ones move to calibrationResearch.sharedSliceValues; a slice
// keeps a value only where it differs, so {...sharedSliceValues,...slice.independentCalibration} is the original. The
// approval flags, the status and the row counts always stay on the slice.
const KEPT_ON_SLICE=new Set(["status","modelApproved","calibratedProbabilityApproved","available","notFittedSlates"]);
function shareCalibration(r){
 const first=r.slices.find(s=>s.independentCalibration)?.independentCalibration;if(!first)return r;
 const every=k=>r.slices.every(s=>!s.independentCalibration||Object.hasOwn(s.independentCalibration,k));
 const shared=Object.fromEntries(Object.entries(first).filter(([k])=>!KEPT_ON_SLICE.has(k)&&every(k)));if(!Object.keys(shared).length)return r;
 const same=new Map(Object.entries(shared).map(([k,v])=>[k,JSON.stringify(v)]));
 return {...r,calibrationResearch:{...r.calibrationResearch,sharedSliceValues:shared},slices:r.slices.map(s=>!s.independentCalibration?s:{...s,
  independentCalibration:Object.fromEntries(Object.entries(s.independentCalibration).filter(([k,v])=>!same.has(k)||same.get(k)!==JSON.stringify(v)))})};
}
// Last resort. Each code revision of a challenger adds its own slices, most of them far below the row gate, so they cannot
// qualify. They leave the public copy only when nothing else is left to leave out, and are counted by model.
function belowRowGate(r){
 const min=r.gates?.rows;if(!Number.isFinite(min))return r;
 const out=s=>s.frozen!==true&&s.qualified!==true&&s.rows<min,gone=r.slices.filter(out);if(!gone.length)return r;
 const byModel={};for(const s of gone)byModel[s.model]=(byModel[s.model]??0)+1;
 return {...r,slices:r.slices.filter(s=>!out(s)),slicesBelowRowGate:{omitted:gone.length,evaluated:r.slices.length,rows:min,byModel}};
}
// Least-read detail first. Each stage removes one named field and leaves the counts beside it.
const STAGES=[
 ["v4V5ConfidenceAudit market-level bands",r=>groups(r,"v4V5ConfidenceAudit",g=>g.market===null?g:without(g,"bands"))],
 ["standardConfidenceBands bands",r=>groups(r,"standardConfidenceBands",g=>without(g,"bands"))],
 ["v4V5ConfidenceAudit market-level factors",r=>groups(r,"v4V5ConfidenceAudit",g=>g.market===null||!g.live?g:{...g,live:without(g.live,"factors")})],
 ["v5AdvancedResearch results",r=>Array.isArray(r.v5AdvancedResearch?.results)?{...r,v5AdvancedResearch:{...without(r.v5AdvancedResearch,"results"),resultCount:r.v5AdvancedResearch.results.length}}:r],
 ["v5PriorProfileResearch results",r=>r.v5PriorProfileResearch?.results?.length?{...r,v5PriorProfileResearch:{...without(r.v5PriorProfileResearch,"results"),resultCount:r.v5PriorProfileResearch.results.length}}:r],
 ["v1V5PairedResearch groups",r=>Array.isArray(r.v1V5PairedResearch?.groups)?{...r,v1V5PairedResearch:{...without(r.v1V5PairedResearch,"groups"),groupCount:r.v1V5PairedResearch.groups.length}}:r],
 ["v4V5ConfidenceAudit market-level groups",r=>{const g=r.v4V5ConfidenceAudit?.groups;if(!Array.isArray(g))return r;
  const kept=g.filter(x=>x.market===null);return kept.length===g.length?r:{...r,v4V5ConfidenceAudit:{...r.v4V5ConfidenceAudit,groups:kept,marketGroupCount:g.length-kept.length}};}],
 ["slices repeated calibration values (kept once in calibrationResearch.sharedSliceValues)",shareCalibration],
 ["offeredSideTierAudit groups",r=>Array.isArray(r.offeredSideTierAudit?.groups)?{...r,offeredSideTierAudit:{...without(r.offeredSideTierAudit,"groups"),groupCount:r.offeredSideTierAudit.groups.length}}:r],
 ["postseason slices",r=>r.postseason?.slices?.length?{...r,postseason:{...without(r.postseason,"slices"),sliceCount:r.postseason.slices.length}}:r],
 ["slices of unfrozen revisions below the row gate",belowRowGate]
];
// One line per statistically qualified slice: exact identity, the side actually offered and calibration standing.
// Descriptive only; it repeats values from `slices` and decides nothing.
function qualifiedIndex(slices){
 return slices.filter(s=>s.qualified===true).map(s=>({model:s.model,modelRevision:s.modelRevision,sport:s.sport,platform:s.platform,tier:s.tier,market:s.market,
  rows:s.rows,slates:s.slates,settledSlates:s.settledSlates??null,qualifiedOnSettledSlates:s.qualifiedOnSettledSlates??null,beatsNeutral:s.beatsNeutral??null,offeredLean:s.offeredLean??null,offeredPayout:s.offeredPayout??null,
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
