"use strict";
// Parallel Goblin / Demon / Underdog alternate research (RP-GOBLIN-PROBABILITY-129). The serial report passed
// GitHub's 360-minute job limit (run 50091545586 cancelled at 355 min), so each tier and phase (development,
// prospective) runs as its own job on one pinned input snapshot and the parts are merged. Helper shape follows the
// candidate in PR #1260 (Dec 17 22:23 UTC): every part keeps the standard training rows and all sports of its tier,
// carries the input digest, and merge rejects a missing, duplicate, mixed-digest or inconsistent part. Frozen modules
// are only called; the report contract (validatePublic) is unchanged.
const assert=require("node:assert/strict");
const X=require("./tier-challenger-evaluation.cjs");
const TIERS=Object.keys(X.TIERS),PHASES=X.PHASES;
const UNITS=TIERS.flatMap(tier=>PHASES.map(phase=>({tier,phase})));
// Standard rows feed every model's calibration; the tier's own rows are the evaluated offers. Other tiers' rows are
// never read by this tier's evaluation, so dropping them leaves the result unchanged.
const keepFor=(tier,grades)=>grades.filter(r=>r&&(r.tier==="standard"||X.TIERS[tier](r)));
function part(tier,phase,grades,finals,opts,inputDigest,{onStage=null}={}){
 assert(TIERS.includes(tier),"tier_part_unknown_tier");assert(PHASES.includes(phase),"tier_part_unknown_phase");
 assert.match(String(inputDigest),/^[a-f0-9]{64}$/);
 const keep=keepFor(tier,grades);
 const ctx=X.tierInputs(keep,finals,opts);
 const meta=X.reportMeta(opts.generatedAt);delete meta.tiers;
 // Parts skip the discarded ablation refits; the serial report keeps them, so the parity job checks on real data that
 // skipping changes nothing.
 const result=X.evaluateTier(tier,keep,finals,ctx,{phases:[phase],onStage,skipAblation:true});
 return {tier,phase,inputDigest,meta,result};
}
// One tier from its two phase parts: development part supplies everything except `prospective`, which comes from
// the prospective part. Shared fields (funnel, rows, slates, alwaysHigher, development cut) must agree exactly.
function joinPhases(dev,pro){
 if(dev.rows===0||pro.rows===0){assert.deepStrictEqual(dev,pro,"tier_part_empty_mismatch");return dev;}
 const {development:_d,prospective:devPro,...devShared}=dev,{development:proDev,prospective,...proShared}=pro;
 assert.deepStrictEqual(devShared,proShared,"tier_part_shared_mismatch");
 assert.equal(proDev.cut,dev.development.cut,"tier_part_cut_mismatch");
 assert.deepStrictEqual(devPro,{},"tier_part_development_has_prospective");
 assert.deepStrictEqual(Object.keys(prospective),Object.keys(X.RESERVES),"tier_part_prospective_incomplete");
 return {...dev,prospective};
}
function merge(parts,inputDigest){
 assert.match(String(inputDigest),/^[a-f0-9]{64}$/);
 assert(Array.isArray(parts),"tier_parts_missing");assert.equal(parts.length,UNITS.length,"tier_parts_count");
 const meta=parts[0].meta,out={...meta,tiers:{}};
 for(const tier of TIERS){
  const got=Object.fromEntries(PHASES.map(phase=>{const ps=parts.filter(x=>x&&x.tier===tier&&x.phase===phase);
   assert.equal(ps.length,1,"tier_part_missing_or_duplicate:"+tier+":"+phase);const p=ps[0];
   assert.equal(p.inputDigest,inputDigest,"tier_part_digest_mismatch");
   assert.deepStrictEqual(p.meta,meta,"tier_part_meta_mismatch");
   assert(Number.isSafeInteger(p.result?.rows)&&p.result.rows>=0,"tier_part_rows_invalid");
   return [phase,p.result];}));
  out.tiers[tier]=joinPhases(got.development,got.prospective);
 }
 X.validatePublic(out);
 return out;
}
module.exports={TIERS,PHASES,UNITS,keepFor,part,merge,joinPhases};
