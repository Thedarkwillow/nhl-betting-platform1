"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{createHash}=require("node:crypto");
const C=require("../src/qualification-public-report.cjs"),{publicCopy}=require("../scripts/report-model-qualification.cjs"),{validate}=require("../scripts/publish-pickfinder-derived.cjs");
const at="2026-12-23T10:00:00.000Z",file="data/model-qualification.json",rev="a".repeat(16);
const slice=(i,qualified=false)=>({model:"v1",modelRevision:rev,platform:"PrizePicks",tier:"demon",sport:"NHL",market:"m"+i,slates:12,settledSlates:11,rows:400,qualified,qualifiedOnSettledSlates:qualified?true:null,beatsNeutral:true,
 offeredLean:{rows:3,slates:1,won:1,hitRate:.3333},independentCalibration:{status:"insufficient_independent_holdout",heldOut:{rows:0,games:0,slates:0}}});
const report=(pad=10)=>({kind:"public_model_qualification_v1",generatedAt:at,researchOnly:true,modelApproved:false,gates:{slates:10},qualifiedSlices:1,rejected:{noRevision:0},byTier:[{tier:"demon"}],
 slices:[slice(0),slice(1,true)],standardConfidenceBands:{groups:[{market:"points",candidates:5,bands:["s".repeat(pad)]}]},
 v4V5ConfidenceAudit:{groups:[{market:null,bands:["n".repeat(pad)],live:{rows:9,factors:{last5:1}}},{market:"points",bands:["p".repeat(pad)],live:{rows:4,factors:{last5:"f".repeat(pad)}}}]},
 v5PriorProfileResearch:{status:"research_evaluated",results:["q".repeat(pad)]},v5AdvancedResearch:{status:"research_evaluated",results:["r".repeat(pad)]},v1V5PairedResearch:{status:"complete",groups:["g".repeat(pad)]},
 offeredSideTierAudit:{status:"complete",totals:{offers:1},groups:["o".repeat(pad)]},
 postseason:{gradedRows:1,slices:["w".repeat(pad)]}});
const memory=()=>{const m=new Map();return {m,putIfAbsent:async(k,b)=>m.has(k)?false:(m.set(k,b),true),read:async k=>m.get(k)};};

test("a report that fits keeps every section and names the archived original",async()=>{
 const s=memory(),r=report(),p=await publicCopy(s,r),[[key,bytes]]=[...s.m];
 a.deepEqual(JSON.parse(bytes),r);a.equal(p.fullReport.sha256,createHash("sha256").update(bytes).digest("hex"));
 a.equal(key,"morning/model-qualification-v1/2026-12-23/"+p.fullReport.sha256+".json");
 const {qualifiedIndex,fullReport,...rest}=p;a.deepEqual(rest,r);a.deepEqual(fullReport.omittedFromPublicCopy,[]);a.equal(fullReport.bytes,bytes.length);
 a.equal(qualifiedIndex.length,1);a.equal(qualifiedIndex[0].market,"m1");a.equal(qualifiedIndex[0].modelRevision,rev);
 a.equal(qualifiedIndex[0].settledSlates,11);a.equal(qualifiedIndex[0].qualifiedOnSettledSlates,true);
 a.equal(qualifiedIndex[0].independentCalibrationStatus,"insufficient_independent_holdout");a.equal(qualifiedIndex[0].calibratedProbabilityApproved,false);
});
test("an oversized report the publisher refuses becomes publishable, with slices, gates and headline groups intact",async()=>{
 const r=report(4e6),t=Date.parse(at)+1000;a.throws(()=>validate(C.encode(r),file,t),/report size limit/);
 const before=JSON.stringify(r),p=await publicCopy(memory(),r),bytes=C.encode(p);
 a.ok(bytes.length<=C.TARGET_BYTES);a.doesNotThrow(()=>validate(bytes,file,t));a.equal(JSON.stringify(r),before);
 for(const k of ["gates","rejected","byTier","qualifiedSlices","modelApproved"])a.deepEqual(p[k],r[k]);
 a.equal(p.v4V5ConfidenceAudit.groups[0].bands.length,1);a.equal(p.v4V5ConfidenceAudit.groups.length,1);a.equal(p.v4V5ConfidenceAudit.marketGroupCount,1);
 const shared=p.calibrationResearch.sharedSliceValues;a.deepEqual(p.slices.map(s=>({...s,independentCalibration:{...shared,...s.independentCalibration}})),r.slices);
 a.equal(p.standardConfidenceBands.groups[0].candidates,5);a.equal(p.v5PriorProfileResearch.resultCount,1);a.equal(p.v5AdvancedResearch.resultCount,1);a.equal(p.v1V5PairedResearch.groupCount,1);a.equal(p.offeredSideTierAudit.groupCount,1);a.equal(p.offeredSideTierAudit.totals.offers,1);a.deepEqual(p.postseason,{gradedRows:1,sliceCount:1});
 a.deepEqual(p.fullReport.omittedFromPublicCopy,C.STAGES.map(([name])=>name).slice(0,-1),"nothing here is below the row gate");
});
test("detail is removed only as far as needed",()=>{
 const r=report(1000),full=C.fullDocument(r),size=C.encode(C.compact(r,full)).length,p=C.compact(r,full,{target:size-500});
 a.deepEqual(p.fullReport.omittedFromPublicCopy,["v4V5ConfidenceAudit market-level bands"]);a.equal(p.standardConfidenceBands.groups[0].bands.length,1);
});
test("fails closed when slices alone do not fit or the archive readback differs",async()=>{
 await a.rejects(publicCopy(memory(),report(),{target:500}),/qualification_public_size/);
 await a.rejects(publicCopy({putIfAbsent:async()=>true,read:async()=>Buffer.from("x")},report()),/immutable_readback_mismatch/);
 await a.rejects(publicCopy({putIfAbsent:async()=>{throw Error("r2_write_denied");}},report()),/r2_write_denied/);
});
test("repeated calibration values move to one place without loss",()=>{
 const base={kind:"k",researchOnly:true,modelApproved:false,calibratedProbabilityApproved:false,gates:{maxEce:.05},heldOut:{rows:0},comparison:null,status:"insufficient_independent_holdout"},
  r={...report(),calibrationResearch:{approved:false}};
 r.slices=[{...slice(0),independentCalibration:base},{...slice(1,true),independentCalibration:{...base,heldOut:{rows:400},comparison:{ece:.02},status:"candidate"}},{...slice(2),independentCalibration:undefined}];
 const [,fn]=C.STAGES.find(([n])=>n.startsWith("slices repeated")),before=JSON.stringify(r),p=fn(r),shared=p.calibrationResearch.sharedSliceValues;
 a.equal(JSON.stringify(r),before);a.equal(p.calibrationResearch.approved,false);
 a.deepEqual(p.slices[0].independentCalibration,{modelApproved:false,calibratedProbabilityApproved:false,status:"insufficient_independent_holdout"});
 a.deepEqual(p.slices[1].independentCalibration,{modelApproved:false,calibratedProbabilityApproved:false,heldOut:{rows:400},comparison:{ece:.02},status:"candidate"});
 for(const i of [0,1])a.deepEqual({...shared,...p.slices[i].independentCalibration},r.slices[i].independentCalibration);
 a.equal(p.slices[2],r.slices[2]);
});
test("only unfrozen slices below the row gate can leave the public copy, and they are counted",()=>{
 const r={...report(),gates:{slates:10,rows:300}};
 r.slices=[{...slice(0),rows:5,frozen:true},{...slice(1),model:"v5",rows:5,frozen:false},{...slice(2),model:"v5",rows:300,frozen:false},{...slice(3,true),model:"v5",rows:5,frozen:false}];
 const [,fn]=C.STAGES.at(-1),p=fn(r);
 a.deepEqual(p.slices.map(s=>s.market),["m0","m2","m3"]);a.deepEqual(p.slicesBelowRowGate,{omitted:1,evaluated:4,rows:300,byModel:{v5:1}});
 a.equal(fn({...r,slices:[r.slices[0]]}).slicesBelowRowGate,undefined);
});
