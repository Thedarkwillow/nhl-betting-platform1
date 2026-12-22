"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),F=require("../src/v5-archived-advanced-fit.cjs");
const day=86400000,t0=Date.parse("2026-10-01T23:00:00Z"),iso=x=>new Date(x).toISOString(),v4="a".repeat(16),v5="b".repeat(16);
function rows(reverse=false){const z=[];for(let d=0;d<40;d++)for(let g=0;g<3;g++)for(let i=0;i<10;i++){const y=i%2,at=t0+d*day;z.push({game:d+"_"+g,slate:iso(at).slice(0,10),quote:at,final:at+7200000,y,p4:.51,p5:.52,factor:reverse&&d>=28?1-y:y});}return z;}
test("candidate improves in all chronological historical segments, never becomes an approved/live weight",()=>{let r=F.fit(rows());a.equal(r.status,"historical_holdout_support_only");a.equal(r.validatedWeight,null);a.equal(r.productionWeight,0);a.equal(r.counts.training.slates,16);a.equal(r.counts.validation.slates,12);a.equal(r.counts.historicalHoldout.slates,12);a.ok(r.candidateWeight>0);});
test("chronological reserve reversal and missing historical sample remain held",()=>{a.equal(F.fit(rows(true)).status,"historical_holdout_not_improved");a.equal(F.fit(rows().slice(0,300)).status,"insufficient_independent_sample");a.equal(F.fit(rows().map(r=>({...r,final:t0+50*day}))).status,"insufficient_independent_sample");});
function fixture(){
 const at=t0,q={platform:"PrizePicks",sport:"NBA",tier:"standard",market:"points",offerId:"x",line:12.5,asOf:iso(at-3600000),startAt:iso(at+3600000)};
 const snap={kind:"restricted_challenger_pregame_v1",readbackAt:iso(at-1800000),revisions:{v4},rows:[{...q,pHigher:{v4:.51}}]};
 const r={...q,pHigher:{v5_pregame:.52},snapshotReadbackAt:snap.readbackAt,v4Archived:.51,v5Inputs:{advancedRevision:"v5_multisport_context_v3",advanced:{opponentDefense:.6,positionShadow:.55},abstain:false}};
 const rescore={kind:"restricted_v5_pregame_rescore_v1",clock:iso(at-60000),completedAt:iso(at-1000),readbackAt:iso(at),revisions:{v5_pregame:v5},rows:[r]};
 const grade={...q,actual:13,outcome:"higher",playerId:"1",eventId:"2",period:"full",officialFinalAt:iso(at+7200000)};
 return {snap,rescore,r,grade,now:at+day/2};
}
test("uses the exact original pregame V4 and matching V5 rescore, deduplicates repeated rescores, separates revisions",()=>{
 const {snap,rescore,grade,now}=fixture();let z=F.audit([snap,rescore,rescore],[grade],{now});
 a.equal(z.admitted,1);a.equal(z.results.length,2);a.equal(z.results[0].eligibleDecisions,1);a.equal(z.results[0].productionWeight,0);
 z=F.audit([snap,rescore,{...rescore,revisions:{v5_pregame:"c".repeat(16)}}],[grade],{now});a.equal(z.results.length,4);a.equal(z.admitted,2);
});
test("late doc, changed threshold, wrong V4, conflicting original, missing/conflicting grade rejected",()=>{
 const {snap,rescore,r,grade,now}=fixture();
 for(const xs of [[rescore],[snap,{...rescore,readbackAt:r.startAt}],[snap,{...rescore,rows:[{...r,v4Archived:.54}]}],[snap,{...snap,rows:[{...snap.rows[0],pHigher:{v4:.53}}]},rescore],[snap,{...rescore,rows:[{...r,line:13.5}]}]])a.equal(F.audit(xs,[grade],{now}).admitted,0);
 a.equal(F.audit([snap,rescore],[grade,{...grade,outcome:"lower",actual:11}],{now}).admitted,0);
 a.equal(F.audit([snap,rescore],[],{now}).admitted,0);
});
test("no future final, malformed feature or unbounded partial output",()=>{
 const {snap,rescore,r,grade,now}=fixture();
 a.equal(F.audit([snap,rescore],[{...grade,officialFinalAt:iso(now+1000)}],{now}).admitted,0);
 const z=F.audit([snap,rescore],[grade],{now,maxFactors:1});a.equal(z.status,"held_bounded_archive");a.deepEqual(z.results,[]);
 const m=F.audit([snap,{...rescore,rows:[{...r,v5Inputs:{...r.v5Inputs,advanced:{invalid:2}}}]}],[grade],{now});a.equal(m.admitted,0);
});

test("archived injury/opponent candidates require the original timely context decision clock",()=>{
 const {snap,rescore,r,grade,now}=fixture(),inputs={...r.v5Inputs,injury:.6,opponent:.55};
 const good={...rescore,rows:[{...r,v5Inputs:{...inputs,decisionAt:rescore.clock}}]};
 const bad={...rescore,rows:[{...r,v5Inputs:{...inputs,decisionAt:r.startAt}}]};
 a.equal(F.audit([snap,good],[grade],{now}).results.length,4);
 a.equal(F.audit([snap,bad],[grade],{now}).results.length,2);
});
