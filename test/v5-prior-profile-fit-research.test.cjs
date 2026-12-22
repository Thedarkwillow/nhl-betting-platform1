"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),F=require("../src/v5-prior-profile-fit-research.cjs"),R=require("../scripts/v5-prior-profile-fit-research.cjs"),P=require("../scripts/v5-prior-profile-evidence.cjs");
const t0=Date.parse("2026-10-01T22:00:00Z"),day=86400000,iso=n=>new Date(n).toISOString(),rev="a".repeat(16),v4="b".repeat(16);
function sample(reverse=false){
 const xs=[];
 for(let d=0;d<40;d++)for(let g=0;g<3;g++)for(let i=0;i<10;i++){
  const y=i%2,v=reverse&&d>=28?1-y:y,at=t0+d*day;
  xs.push({y,value:v+1,v5:.52,v4:.51,game:d+"_"+g,slate:iso(at).slice(0,10),capture:at,final:at+7200000});
 }
 return xs;
}
test("train, validation and untouched holdout are disjoint; only research candidate, no validated/live coefficient",()=>{
 const r=F.fit(sample());assert.equal(r.status,"historical_holdout_support_only");assert.equal(r.counts.training.slates,16);assert.equal(r.counts.validation.slates,12);assert.equal(r.counts.holdout.slates,12);assert.equal(r.validatedWeight,null);assert.equal(r.productionWeight,0);assert.ok(r.candidate.logOddsPerTrainingSd>0);
});
test("holdout reversal cannot validate a fitted weight",()=>{assert.equal(F.fit(sample(true)).status,"holdout_not_improved");});
test("small samples, late training finals, constant rates and absent class fail closed",()=>{
 assert.equal(F.fit(sample().slice(0,300)).status,"insufficient_independent_chronological_evidence");
 assert.equal(F.fit(sample().map(x=>({...x,final:t0+60*day}))).status,"insufficient_independent_chronological_evidence");
 assert.equal(F.fit(sample().map(x=>({...x,value:3}))).status,"constant_training_factor");
 assert.equal(F.fit(sample().map(x=>({...x,y:1}))).status,"insufficient_independent_chronological_evidence");
});
function fixture(){
 const at=t0,captureAt=iso(at+60000),startAt=iso(at+3600000),asOf=iso(at-7200000),parentReadbackAt=iso(at-60000),snapshotReadbackAt=iso(at-3600000),completedAt=iso(at+61000),readbackAt=iso(at+62000);
 const x={platform:"PrizePicks",sport:"NBA",tier:"standard",market:"points",offerId:"offer",asOf,startAt,line:12.5,eventId:"12",playerId:"34",team:"BOS",opponent:"NYK"};
 const src={researchOnly:true,modelApproved:false,team:"BOS",asOf:iso(at-300000),availableAt:iso(at-120000),digest:"a".repeat(64),rates:[{playerId:"34",team:"BOS",games:5,minutes:120,personalFoulsPer36:2,eventIds:["1","2","3","4","5"]}]};
 const feature=P.feature(x,captureAt,src,null),base={key:"base",readbackAt:snapshotReadbackAt,revisions:{v4},rows:[{...x,pHigher:{v4:.51}}]},parent={key:"morning/challenger-pregame-v1/parent",clock:iso(at-120000),completedAt:iso(at-90000),readbackAt:parentReadbackAt,revisions:{v5_pregame:rev},rows:[{...x,pHigher:{v5_pregame:.52},v4Archived:.51,snapshotReadbackAt}]};
 const row={...x,parentKey:parent.key,parentReadbackAt,parentRevision:rev,parentV5:.52,parentV4:.51,feature};
 const grade={...x,period:"full",actual:13,outcome:"higher",officialFinalAt:iso(at+7200000)};
 const evidence={row,captureAt,completedAt,readbackAt},snapshots=[base,parent],now=at+day/2;
 return {x,src,row,parent,base,evidence,snapshots,grade,now,captureAt};
}
test("same source, exact parent revision, exact original V4, independent final; duplicates stay one",()=>{
 const f=fixture(),r=F.audit([f.evidence,f.evidence],f.snapshots,[f.grade],{now:f.now});assert.equal(r.results.length,1);assert.equal(r.results[0].counts.training.rows+r.results[0].counts.validation.rows+r.results[0].counts.holdout.rows,1);assert.equal(r.results[0].validatedWeight,null);
 for(const change of [{parentV4:.53},{parentRevision:v4},{playerId:"other"},{line:13.5}]){
  const z=F.audit([{...f.evidence,row:{...f.row,...change}}],f.snapshots,[f.grade],{now:f.now});assert.equal(z.results.length,0);
 }
 assert.equal(F.audit([f.evidence],[f.parent],[f.grade],{now:f.now}).results.length,0);
 assert.equal(F.audit([f.evidence],f.snapshots,[f.grade,{...f.grade,actual:11,outcome:"lower"}],{now:f.now}).results.length,0);
 assert.equal(F.audit([{...f.evidence,readbackAt:f.x.startAt}],f.snapshots,[f.grade],{now:f.now}).results.length,0);
});
test("archive digest and source replay verified; budget or corruption cannot emit fit",async()=>{
 const f=fixture(),{createHash}=require("node:crypto"),date=f.captureAt.slice(0,10),root="morning/v5-prior-profile-evidence-v1/"+date;
 const body=Buffer.from(JSON.stringify({kind:"restricted_v5_prior_profile_evidence_v1",researchOnly:true,modelApproved:false,featureOnly:true,captureAt:f.captureAt,completedAt:f.evidence.completedAt,rows:[f.row]}));
 const digest=createHash("sha256").update(body).digest("hex"),key=root+"/"+digest+".json",map=new Map([[key,body],[root+"/index/0.json",Buffer.from(JSON.stringify({kind:"restricted_v5_prior_profile_index_v1",key,digest,readbackAt:f.evidence.readbackAt}))]]);
 const arc={read:async k=>map.get(k)},opts={now:f.now,days:2,readNba:async()=>f.src,readNhl:async()=>null};
 let r=await R.run(arc,f.snapshots,[f.grade],opts);assert.equal(r.verifiedRows,1);assert.equal(r.status,"research_evaluated");assert.equal(r.results.length,1);
 r=await R.run(arc,f.snapshots,[f.grade],{...opts,readNba:async()=>({...f.src,rates:[{...f.src.rates[0],personalFoulsPer36:3}]})});assert.equal(r.verifiedRows,0);assert.equal(r.unsupported,1);
 r=await R.run(arc,f.snapshots,[f.grade],{...opts,maxReads:1});assert.equal(r.status,"held_incomplete_or_invalid_source_read");assert.deepEqual(r.results,[]);
 map.set(key,Buffer.from("bad"));r=await R.run(arc,f.snapshots,[f.grade],opts);assert.equal(r.status,"held_incomplete_or_invalid_source_read");assert.deepEqual(r.results,[]);
});
