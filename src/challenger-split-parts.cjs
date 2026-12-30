"use strict";
// Parallel challenger v3 and v4 evaluation reports (RP-EVAL-RUNTIME-TIMEOUTS). One serial job passed GitHub's
// 360-minute limit (every v4 report from Dec 17 to Dec 22; v3 reached 338 minutes on Dec 21), so the two independent
// splits of a report (development and prospective reserve) run as separate jobs and are joined here. The frozen
// evaluators are only called: each split is selected with options they already accept, and no model, cut, gate or
// calibration rule changes.
//
// One known difference from the serial v4 report: the frozen NBA context keeps its league average for a UTC day from
// the first game time asked for on that day. Serially, the reserve split reuses averages the development split asked
// for first; here each split starts with an empty context, so the reserve no longer depends on the development split.
const assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const PHASES=["development","reserve"];
function phaseOptions(opts,phase){
 if(phase===null)return opts;
 assert(PHASES.includes(phase),"split_part_unknown_phase");
 // Without an opening date the evaluator skips the reserve but still reports the challenger revision.
 if(phase==="development")return {...opts,reserve:{...opts.reserve,opensFrom:null}};
 // A zero holdout share puts the development cut past the last slate, so the evaluator skips that split.
 return {...opts,holdoutShare:0};
}
// Shares of one split score the same rows with the same models and differ only in which ablation groups they refitted
// (src/ablation-skip.cjs). Joining requires everything else to be identical and every group exactly once.
function joinShares(parts,challenger,groups){
 if(!parts.some(p=>p?.share))return parts;
 return PHASES.map(phase=>{
  const got=parts.filter(p=>p?.phase===phase),n=got[0]?.share?.[1];
  assert(Number.isInteger(n)&&n>1&&got.length===n,"split_share_count");
  got.sort((x,y)=>x.share?.[0]-y.share?.[0]);assert(got.every((p,k)=>p.share?.[0]===k+1&&p.share[1]===n),"split_share_missing_or_duplicate");
  // A split without any graded row has no ablation table to join.
  const table=p=>p.report?.[phase]?.[challenger]?.ablation,bare=({share:_s,...p})=>({...p,report:{...p.report,[phase]:p.report[phase]&&{...p.report[phase],[challenger]:{...p.report[phase][challenger],ablation:null}}}});
  for(const p of got.slice(1))assert.deepStrictEqual(bare(p),bare(got[0]),"split_share_mismatch");
  const {share:_s,...out}=got[0];if(!table(got[0]))return out;
  const all=got.flatMap(p=>Object.entries(table(p))),by=new Map(all);
  // No fitted holdout: the evaluator returns before the ablation step and every table is empty.
  if(!all.length)return out;
  assert(all.length===groups.length&&groups.every(g=>by.has(g)),"split_share_groups");
  const split=out.report[phase];
  return {...out,report:{...out.report,[phase]:{...split,[challenger]:{...split[challenger],ablation:Object.fromEntries(groups.map(g=>[g,by.get(g)]))}}}};
 });
}
function merge(parts,digest,validatePublic){
 assert.match(String(digest),/^[a-f0-9]{64}$/);
 assert(Array.isArray(parts)&&parts.length===PHASES.length,"split_parts_count");
 const [dev,res]=PHASES.map(phase=>{const got=parts.filter(p=>p?.phase===phase);
  assert.equal(got.length,1,"split_part_missing_or_duplicate");assert.equal(got[0].inputDigest,digest,"split_part_digest_mismatch");return got[0].report;});
 const shared=({development:_d,reserve:_r,...rest})=>rest;
 assert.deepStrictEqual(shared(dev),shared(res),"split_part_shared_mismatch");
 assert.equal(dev.reserve,null,"split_part_development_has_reserve");assert.equal(res.development,null,"split_part_reserve_has_development");
 assert(res.reserve,"split_part_reserve_missing");
 // Both splits divide the same scored rows, so their totals must agree.
 if(dev.development){const n=s=>s.rows.train+s.rows.holdout;assert.equal(n(dev.development),n(res.reserve),"split_part_row_total_mismatch");}
 const out={...dev,reserve:res.reserve};validatePublic(out);return out;
}
// Content digest of the loaded inputs, one row at a time (the finals alone pass the maximum string length).
function inputDigest(input){
 const h=createHash("sha256");
 for(const k of Object.keys(input).sort()){h.update("\n#"+k+"\n");const v=input[k];
  if(!Array.isArray(v)){h.update(JSON.stringify(v));continue;}
  let batch=[];for(const row of v){batch.push(JSON.stringify(row));if(batch.length===2000){h.update(batch.join("\n")+"\n");batch=[];}}
  h.update(batch.join("\n")+"\n"+v.length);}
 return h.digest("hex");
}
// The jobs load the archive at different moments. prepare records which keys did not exist yet; the part jobs treat
// those keys as still absent, so a document archived in between cannot enter one split only. Keys are kept as hashes.
const keyHash=k=>createHash("sha256").update(String(k)).digest("hex").slice(0,16);
// Every read method is wrapped: settlement reads use sharedRange when the archive has it, so a method left out here lets
// a settlement archived after prepare into the part jobs.
const READS=["read","readRange","sharedRange"];
const wrapReads=(a,wrap)=>({...a,...Object.fromEntries(READS.filter(m=>typeof a[m]==="function").map(m=>[m,wrap(a[m].bind(a))]))});
function recordAbsent(a){
 const absent=new Set();
 return {archive:wrapReads(a,read=>async(k,...r)=>{const v=await read(k,...r);if(v===null)absent.add(keyHash(k));return v;}),absent:()=>[...absent].sort()};
}
function replayAbsent(a,hashes){
 const absent=new Set(hashes);
 return wrapReads(a,read=>async(k,...r)=>absent.has(keyHash(k))?null:read(k,...r));
}
module.exports={PHASES,phaseOptions,joinShares,merge,inputDigest,recordAbsent,replayAbsent};
