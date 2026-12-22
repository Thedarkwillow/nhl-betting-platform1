"use strict";
// Research on as-issued advanced context candidates retained in immutable
// V5 pregame rescores. Reuses the existing qualification snapshot/grade load.
// Never supplies live coefficients, rewrites a forecast, or implies approval.
const Q=require("./model-qualification.cjs"),dt=Date.parse;
const GATE=Object.freeze({rows:300,slates:10,games:30}),W=[0,.05,.1,.15,.2,.25,.3,.4,.5];
const prob=x=>Number.isFinite(x)&&x>=0&&x<=1,rev=x=>/^[a-f0-9]{16}$/.test(x??"");
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length,clip=x=>Math.min(.999999,Math.max(.000001,x));
const dims=xs=>({rows:xs.length,slates:new Set(xs.map(x=>x.slate)).size,games:new Set(xs.map(x=>x.game)).size});
const enough=xs=>Object.entries(GATE).every(([k,v])=>dims(xs)[k]>=v)&&new Set(xs.map(x=>x.y)).size===2;
const exact=(a,b)=>["sport","platform","tier","market","offerId","asOf","line"].every(k=>a[k]===b[k])&&dt(a.startAt)===dt(b.startAt);
const blend=(x,w)=>w===0?x.p4:(1-w)*x.p4+w*x.factor;
const loss=(p,y,k)=>k==="brier"?(p-y)**2:-(y*Math.log(clip(p))+(1-y)*Math.log(1-clip(p)));
function byGame(rows,fn){
 const m=new Map();for(const x of rows){const v=m.get(x.game)??{n:0,s:0};v.n++;v.s+=fn(x);m.set(x.game,v);}
 return [...m.values()].map(x=>x.s/x.n);
}
function compare(rows,w,base,kind){
 const d=byGame(rows,x=>loss(blend(x,w),x.y,kind)-loss(x[base],x.y,kind)),m=mean(d),se=Math.sqrt(d.reduce((s,x)=>s+(x-m)**2,0)/(d.length-1)/d.length);
 return {games:d.length,meanDelta:m,descriptiveCI95:[m-2.05*se,m+2.05*se]};
}
function fit(rows){
 const slates=[...new Set(rows.map(x=>x.slate))].sort(),i=Math.floor(slates.length*.4),j=Math.floor(slates.length*.7);
 const va=rows.filter(x=>x.slate>=slates[i]&&x.slate<slates[j]),ho=rows.filter(x=>x.slate>=slates[j]);
 const cut=va.reduce((n,x)=>Math.min(n,x.quote),Infinity),holdCut=ho.reduce((n,x)=>Math.min(n,x.quote),Infinity);
 const train=rows.filter(x=>x.slate<slates[i]&&x.final<cut),val=va.filter(x=>x.final<holdCut);
 const counts={training:dims(train),validation:dims(val),historicalHoldout:dims(ho)};
 const held=status=>({status,counts,validatedWeight:null,productionWeight:0});
 if(![train,val,ho].every(enough))return held("insufficient_independent_sample");
 let best=0,bestLoss=Infinity;
 for(const w of W){const b=mean(byGame(train,x=>loss(blend(x,w),x.y,"brier")));if(b<bestLoss-1e-12){bestLoss=b;best=w;}}
 if(!best)return held("training_selected_zero");
 const evaluate=xs=>Object.fromEntries(["p4","p5"].flatMap(base=>["brier","logLoss"].map(k=>[base+"_"+k,compare(xs,best,base,k)])));
 const validation=evaluate(val);
 if(!Object.values(validation).every(x=>x.meanDelta<0))return {...held("no_validation_improvement_against_both_parents"),validation};
 const historicalHoldout=evaluate(ho),supported=Object.values(historicalHoldout).every(x=>x.descriptiveCI95[1]<0);
 return {...held(supported?"historical_holdout_support_only":"historical_holdout_not_improved"),candidateWeight:best,validation,historicalHoldout};
}
function audit(snapshots,grades,{now=Date.now(),maxRows=150000,maxFactors=64}={}){
 if(!Number.isFinite(now)||!Number.isSafeInteger(maxRows)||maxRows<1||maxRows>150000||!Number.isSafeInteger(maxFactors)||maxFactors<1||maxFactors>64)throw Error("advanced_fit_budget");
 const report={kind:"v5_archived_advanced_factor_research_v1",researchOnly:true,modelApproved:false,rule:"As-issued context candidates, exact original V4 and V5 rescore revisions; earliest eligible rescore per threshold, independent official outcome and strict chronological train, validate and historical holdout; no production weights or qualification. Future frozen confirmatory test and multiple-comparison review required.",factorGroups:0,admitted:0,rejected:{},results:[]};
 const reject=k=>report.rejected[k]=(report.rejected[k]??0)+1;
 const held=()=>({...report,status:"held_bounded_archive",results:[]});
 const wanted=new Set(),rows=new Map(),sources=new Map(),factorNames=new Set();
 for(const s of snapshots){
  if(s.kind!=="restricted_v5_pregame_rescore_v1"||!rev(s.revisions?.v5_pregame))continue;
  for(const r of s.rows??[]){
   if(r.secondarySource||!["PrizePicks","Underdog"].includes(r.platform)||!["NBA","NHL","NFL"].includes(r.sport)||!r.market||!r.tier||!r.offerId||!Number.isFinite(r.line)||!prob(r.v4Archived)||!prob(r.pHigher?.v5_pregame)||r.v5Inputs?.abstain===true)continue;
   if(!(dt(r.asOf)<=dt(r.snapshotReadbackAt)&&dt(r.snapshotReadbackAt)<=dt(s.clock)&&dt(s.clock)<=dt(s.completedAt)&&dt(s.completedAt)<=dt(s.readbackAt)&&dt(s.readbackAt)<dt(r.startAt)-900000)){reject("late_or_invalid_clock");continue;}
   const advanced=r.v5Inputs?.advanced,ar=r.v5Inputs?.advancedRevision;
   if(!/^v5_multisport_context_v\d+$/.test(ar??"")||!advanced||typeof advanced!=="object"||Array.isArray(advanced)){reject("no_advanced_revision_or_features");continue;}
   const fs=Object.entries(advanced).filter(([k,v])=>/^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(k)&&!["injuryRedistributionArchived","opponentAbsenceArchived"].includes(k)&&prob(v));
   // The original rescore records these candidate probabilities separately.
   // Only use them with an explicit pre-rescore archived decision clock.
   if(dt(r.v5Inputs.decisionAt)<=dt(s.clock)){
    for(const [name,k] of [["injuryRedistributionArchived","injury"],["opponentAbsenceArchived","opponent"]])if(prob(r.v5Inputs[k]))fs.push([name,r.v5Inputs[k]]);
   }
   fs.sort(([a],[b])=>a.localeCompare(b));
   if(!fs.length)continue;for(const [k] of fs)factorNames.add(k);if(factorNames.size>maxFactors)return held();
   const key=JSON.stringify([Q.gradeJoinKey(r),dt(r.snapshotReadbackAt)]),id=JSON.stringify([r.platform,r.sport,r.tier,r.market,r.offerId,r.line,dt(r.startAt),s.revisions.v5_pregame,ar,key]);
   const cell={r,fs,ar,v5:s.revisions.v5_pregame,at:dt(s.readbackAt),key};
   const old=rows.get(id);
   if(!old||!old.conflict&&cell.at<old.at)rows.set(id,cell);
   else if(old.at===cell.at&&(!exact(old.r,r)||old.r.v4Archived!==r.v4Archived||old.r.pHigher.v5_pregame!==r.pHigher.v5_pregame||JSON.stringify(old.fs)!==JSON.stringify(fs)))old.conflict=true;
   wanted.add(key);if(rows.size>maxRows||wanted.size>maxRows)return held();
  }
 }
 for(const s of snapshots){
  if(s.kind!=="restricted_challenger_pregame_v1"||!rev(s.revisions?.v4))continue;
  for(const x of s.rows??[]){
   const id=JSON.stringify([Q.gradeJoinKey(x),dt(s.readbackAt)]);
   if(!wanted.has(id)||x.secondarySource||!prob(x.pHigher?.v4)||!(dt(x.asOf)<=dt(s.readbackAt)&&dt(s.readbackAt)<dt(x.startAt)-900000))continue;
   const old=sources.get(id);
   if(sources.has(id)&&(!old||!exact(old.row,x)||old.row.pHigher.v4!==x.pHigher.v4||old.revision!==s.revisions.v4))sources.set(id,null);
   else sources.set(id,{row:x,revision:s.revisions.v4});
  }
 }
 const candidates=new Map(),gradeKeys=new Set();
 for(const z of rows.values()){
  const x=z.r,o=sources.get(z.key);
  if(z.conflict||!o||!exact(x,o.row)||o.row.pHigher.v4!==x.v4Archived){reject("original_v4_or_candidate_conflict");continue;}
  const id=JSON.stringify([x.platform,x.sport,x.tier,x.market,x.offerId,x.line,dt(x.startAt),o.revision,z.v5,z.ar]);
  const old=candidates.get(id),candidate={...z,v4:o.revision};
  if(!old||!old.conflict&&(dt(x.asOf)<dt(old.r.asOf)||dt(x.asOf)===dt(old.r.asOf)&&z.at<old.at))candidates.set(id,candidate);
  else if(dt(x.asOf)===dt(old.r.asOf)&&z.at===old.at&&(x.v4Archived!==old.r.v4Archived||x.pHigher.v5_pregame!==old.r.pHigher.v5_pregame||JSON.stringify(z.fs)!==JSON.stringify(old.fs)))old.conflict=true;
  gradeKeys.add(Q.gradeJoinKey(x));
 }
 // Filter before indexing so the already-loaded large grade array is not
 // copied or reindexed in its entirety for this optional research section.
 function* needed(){for(const g of grades)if(gradeKeys.has(Q.gradeJoinKey(g)))yield g;}
 const gi=Q.indexGrades(needed()),groups=new Map();
 for(const z of candidates.values()){
  const x=z.r,entry=gi.get(Q.gradeJoinKey(x)),g=entry?.row;
  if(z.conflict||!g||entry.conflict||Q.gradeIdentityReason(x,g)||Q.gradeOutcomeReason(x,g)){reject("missing_or_conflicting_independent_grade");continue;}
  const final=dt(g.officialFinalAt);
  if(!(dt(x.startAt)<final&&final<now)){reject("final_clock");continue;}
  const id=JSON.stringify([x.platform,x.sport,x.tier,x.market,g.period,z.v4,z.v5,z.ar]),v={...z,y:Number(g.outcome==="higher"),game:String(g.eventId),slate:Q.pacificSlate(x.startAt),quote:dt(x.asOf),final,p4:x.v4Archived,p5:x.pHigher.v5_pregame};
  (groups.get(id)??groups.set(id,[]).get(id)).push(v);report.admitted++;
 }
 for(const [id,rs] of groups){
  const [platform,sport,tier,market,period,v4Revision,v5Revision,advancedRevision]=JSON.parse(id),names=[...new Set(rs.flatMap(r=>r.fs.map(([k])=>k)))].sort();
  for(const factor of names){
   const v=rs.flatMap(r=>{const f=r.fs.find(([k])=>k===factor);return f?[{game:r.game,slate:r.slate,quote:r.quote,final:r.final,y:r.y,p4:r.p4,p5:r.p5,factor:f[1]}]:[];});
   report.results.push({platform,sport,tier,market,period,v4Revision,v5Revision,advancedRevision,factor,eligibleDecisions:v.length,...fit(v)});
  }
 }
 report.factorGroups=report.results.length;return {...report,status:report.admitted?"research_evaluated":"no_eligible_archived_advanced_inputs"};
}
module.exports={audit,fit};
