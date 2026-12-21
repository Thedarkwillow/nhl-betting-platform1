"use strict";
// Counts-only research. Never qualifies a model or changes frozen predictions.
const Q=require("./model-qualification.cjs");
const dt=Date.parse, valid=p=>Number.isFinite(p)&&p>=0&&p<=1, revision=s=>/^[a-f0-9]{16}$/.test(s??"");
const round=p=>Math.round(p*1e5)/1e5, feature=k=>/^[a-zA-Z][a-zA-Z0-9]{0,60}$/.test(k);
const tiers=["standard","goblin"], sports=["NBA","NFL","NHL"], platforms=["PrizePicks","Underdog"];
function offerSideEvidence(g){
 const sides=[...new Set((Array.isArray(g.sides)?g.sides:[]).filter(s=>s==="Higher"||s==="Lower"))];
 return sides.length?{offeredSides:sides,offeredSideTiers:Object.fromEntries(sides.map(s=>[s,g.sideTiers?.[s]??g.tier??"standard"]))}:{};
}
function sideList(x){
 return Array.isArray(x.offeredSides)?x.offeredSides.filter(s=>["Higher","Lower"].includes(s)&&x.offeredSideTiers?.[s]===x.tier):[];
}
const sameSides=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
const eligible=(x,s)=>!x.secondarySource&&sports.includes(x.sport)&&platforms.includes(x.platform)&&tiers.includes(x.tier)&&
 typeof x.market==="string"&&x.offerId!=null&&Number.isFinite(x.line)&&dt(x.asOf)<=dt(s.readbackAt)&&dt(s.readbackAt)<dt(x.startAt)-15*60000;
// Leave-one-input-out score, using exactly the original scoring function and weights. No fabricated source
// values. If a factor has no actual effect (including zero validated weight), the delta is zero.
function effectEvidence(context,score,combine){
 if(!valid(score))return {};
 const out={};
 for(const [name,k] of [["injuryRedistribution","injury"],["opponentAbsence","opponent"]]){
  if(!valid(context[k]))continue;
  const p=combine({...context,[k]:null});if(valid(p))out[name]=round(p);
 }
 for(const [k,v] of Object.entries(context.advanced??{})){
  if(!feature(k)||!valid(v))continue;
  const advanced={...context.advanced};delete advanced[k];
  const p=combine({...context,advanced});if(valid(p))out[k]=round(p);
 }
 return out;
}
const actual=(x,g)=>{
 const v=g.get(Q.gradeJoinKey(x));
 if(!v)return {reason:"missingGrade"};
 if(v.conflict)return {reason:"gradeConflict"};
 const r=v.row,reason=Q.gradeIdentityReason(x,r);
 if(reason)return {reason};
 return {r,reason:Q.gradeOutcomeReason(x,r)};
};
const picks=(p,sides)=>{
 const options=sides.map(s=>({side:s==="Higher"?"higher":"lower",confidence:s==="Higher"?p:1-p}));
 if(!options.length)return null;
 options.sort((a,b)=>b.confidence-a.confidence||a.side.localeCompare(b.side));return options[0];
};
const metric=()=>({n:0,hits:0,brier:0,logLoss:0,higher:{n:0,hits:0},lower:{n:0,hits:0}});
const addMetric=(m,p,side,y)=>{const hit=Number(side===(y?"higher":"lower")),q=Math.max(1e-8,Math.min(1-1e-8,p));m.n++;m.hits+=hit;m.brier+=(p-y)**2;m.logLoss-=y*Math.log(q)+(1-y)*Math.log(1-q);m[side].n++;m[side].hits+=hit;};
const finishMetric=m=>({rows:m.n,hits:m.hits,hitRate:m.n?round(m.hits/m.n):null,brier:m.n?round(m.brier/m.n):null,logLoss:m.n?round(m.logLoss/m.n):null,bySide:Object.fromEntries(["higher","lower"].map(s=>[s,{...m[s],hitRate:m[s].n?round(m[s].hits/m[s].n):null}]))});
const bump=(obj,k)=>obj[k]=(obj[k]??0)+1;
const offerKey=x=>JSON.stringify([x.market,x.offerId,x.line,dt(x.startAt)]);
function audit(snapshots,grades){
 const g=Q.indexGrades(grades),groups=new Map(),parents=new Map(),rejected={};
 // Parent is the actual same-clock, same-offer V4 snapshot; don't infer historical model revision from current code.
 for(const s of snapshots)if(revision(s.revisions?.v4))for(const x of s.rows??[])if(eligible(x,s)&&valid(x.pHigher?.v4))
  parents.set(JSON.stringify([Q.gradeJoinKey(x),dt(s.readbackAt),x.pHigher.v4]),s.revisions.v4);
 for(const s of snapshots)for(const x of s.rows??[]){
  if(!eligible(x,s))continue;
  const near=valid(x.v4Archived),lane=near?"near_game":"snapshot",p4=near?x.v4Archived:x.pHigher?.v4,p5=near?x.pHigher?.v5_pregame:x.pHigher?.v5;
  const v4=near?parents.get(JSON.stringify([Q.gradeJoinKey(x),dt(x.snapshotReadbackAt),p4])):s.revisions?.v4;
  const v5=near?s.revisions?.v5_pregame:s.v5?.revision;
  if(!valid(p4)||!revision(v4)||!revision(v5)){bump(rejected,"missingExactParentOrRevision");continue;}
  // Separate by lane and exact model revisions; report all markets plus market-specific groups.
  for(const market of [x.market,null]){
   const key=JSON.stringify([lane,v4,v5,x.platform,x.sport,x.tier,market]),m=groups.get(key)??groups.set(key,new Map()).get(key);
   const id=offerKey(x),old=m.get(id),at=dt(x.asOf),readback=dt(s.readbackAt);
   const item={x,p4,p5,at,readback,id,slate:Q.pacificSlate(x.startAt)};
   if(old&&old.at===at&&(old.p4!==p4||old.readback===readback&&old.p5!==p5)){old.conflict=true;continue;}
   if(!old||at<old.at||at===old.at&&readback<old.readback&&!old.conflict)m.set(id,item);
  }
 }
 const result=[];
 for(const [key,items] of groups){
  const [lane,v4Revision,v5Revision,platform,sport,tier,market]=JSON.parse(key);
  const live={rows:0,scoredByBoth:0,changedFromV4:0,maxAbsoluteChange:0,abstained:0,missingV5:0,gradeReasons:{},factors:{},pairedDecided:0,pairedV4:metric(),pairedV5:metric()},bySlate=new Map(),sideEvidence={archived:0,legacyExactGrade:0,missing:0,conflict:0};
  for(const v of items.values()){
   if(v.conflict){bump(live.gradeReasons,"conflictingForecast");continue;}
   const {x,p4,p5,slate}=v;live.rows++;
   const {r,reason}=actual(x,g),inferred=r?sideList({...x,...offerSideEvidence(r)}):[],archived=sideList(x);
   let sides=archived.length?archived:inferred;
   if(archived.length&&r&&!sameSides(archived,inferred)){sideEvidence.conflict++;sides=[];}
   else if(archived.length)sideEvidence.archived++;
   else if(inferred.length)sideEvidence.legacyExactGrade++;
   else sideEvidence.missing++;
   if(!valid(p5)){if(x.v5Inputs?.abstain)live.abstained++;else live.missingV5++;continue;}
   live.scoredByBoth++;const delta=Math.abs(p5-p4);
   if(delta>1e-9){live.changedFromV4++;live.maxAbsoluteChange=Math.max(live.maxAbsoluteChange,delta);}
   const y=r?.outcome==="higher"?1:0;
   const p4pick=picks(p4,sides),p5pick=picks(p5,sides);
   if(reason)bump(live.gradeReasons,reason);
   else if(!sides.length)bump(live.gradeReasons,"sideEvidenceUnavailable");
   else{live.pairedDecided++;addMetric(live.pairedV4,p4,p4pick.side,y);addMetric(live.pairedV5,p5,p5pick.side,y);}
   // Real archived factor probabilities and ablation values (if emitted by the scoring revision).
   const inputs={...x.v5Inputs?.advanced,injuryRedistribution:x.v5Inputs?.injury,opponentAbsence:x.v5Inputs?.opponent};
   for(const [k,q] of Object.entries(inputs)){
    if(!feature(k)||!valid(q))continue;
    const f=live.factors[k]??={covered:0,rawDifferentFromV4:0,ablationReadbacks:0,changedScore:0,maxAbsoluteEffect:0,graded:0,brierDeltaRaw:0,gradedAblations:0,brierDeltaAblation:0};
    f.covered++;if(Math.abs(q-p4)>1e-9)f.rawDifferentFromV4++;
    const without=x.v5Inputs?.scoreWithout?.[k];
    if(valid(without)){f.ablationReadbacks++;const d=Math.abs(p5-without);if(d>1e-9){f.changedScore++;f.maxAbsoluteEffect=Math.max(f.maxAbsoluteEffect,d);}}
    if(!reason){f.graded++;f.brierDeltaRaw+=(q-y)**2-(p4-y)**2;
     if(valid(without)){f.gradedAblations++;f.brierDeltaAblation+=(p5-y)**2-(without-y)**2;}}
   }
   if(!sides.length)continue;
   (bySlate.get(slate)??bySlate.set(slate,[]).get(slate)).push({...v,r,reason,p4pick,p5pick});
  }
  for(const f of Object.values(live.factors)){
   f.maxAbsoluteEffect=round(f.maxAbsoluteEffect);f.brierDeltaRaw=f.graded?round(f.brierDeltaRaw/f.graded):null;
   f.brierDeltaAblation=f.gradedAblations?round(f.brierDeltaAblation/f.gradedAblations):null;
  }
  live.maxAbsoluteChange=round(live.maxAbsoluteChange);live.pairedV4=finishMetric(live.pairedV4);live.pairedV5=finishMetric(live.pairedV5);
  const bands=[];
  for(const rankModel of ["v4","v5"]){
   const sorted=[...bySlate.values()].map(a=>[...a].sort((u,v)=>v[rankModel==="v4"?"p4pick":"p5pick"].confidence-u[rankModel==="v4"?"p4pick":"p5pick"].confidence||u.id.localeCompare(v.id)));
   for(const selection of [1,5,10,20,100,"best4"]){
    const selected=sorted.flatMap(a=>a.slice(0,selection==="best4"?4:Math.ceil(a.length*selection/100)));
    const a4=metric(),a5=metric(),reasons={},games=new Set();
    for(const v of selected){if(v.reason){bump(reasons,v.reason);continue;}games.add(String(v.r.eventId));const y=Number(v.r.outcome==="higher");addMetric(a4,v.p4,v.p4pick.side,y);addMetric(a5,v.p5,v.p5pick.side,y);}
    bands.push({rankModel,selection,selected:selected.length,slates:sorted.length,decided:a4.n,games:games.size,gradeReasons:reasons,v4:finishMetric(a4),v5:finishMetric(a5)});
   }
  }
  result.push({lane,v4Revision,v5Revision,platform,sport,tier,market,sideEvidence,eligibleForRanking:[...bySlate.values()].reduce((n,a)=>n+a.length,0),live,bands});
 }
 return {kind:"v4_v5_confidence_audit_v1",researchOnly:true,modelApproved:false,rule:"Exact revisions and original pregame clock; earliest offer per threshold, separate snapshot and near-game lanes. Rank only actually offered sides, before examining outcomes. Legacy exact grade rows supply original copied offer-side metadata; missing side evidence excluded and counted, not silently assumed. Raw factors are not calibrated probabilities; ablation scores use original weights. Missing grades never become losses. Top bands are descriptive, not qualification.",rejected,groups:result};
}
module.exports={audit,offerSideEvidence,effectEvidence};
