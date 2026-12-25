"use strict";
// Counts-only research on a common original-snapshot cohort. Neither a
// qualification gate nor a selection algorithm. V5 revisions stay separate.
const Q=require("./model-qualification.cjs"),dt=Date.parse;
const models=["v1","v2","v3","v4","v5"],rev=x=>/^[a-f0-9]{16}$/.test(x??""),valid=x=>Number.isFinite(x)&&x>=0&&x<=1;
const r5=x=>Math.round(x*1e5)/1e5;
const meta=x=>JSON.stringify([x.platform,x.sport,x.tier,x.market,x.line,dt(x.startAt)]);
const identityFields=["eventId","playerId","period"],present=v=>v!==null&&v!==undefined&&String(v).trim()!=="";
const conflictDetails=()=>({frozenProbability:{},frozenMetadata:{},sameReadbackProbability:{},sameClockMetadata:0});
const countConflict=(d,k,m)=>{d[k][m]=(d[k][m]??0)+1;};
function audit(snapshots,grades){
 const forecastConflictDetails=conflictDetails(),grade=Q.indexGrades(grades),frozen=new Map(),identities=new Map(),groups=new Map(),rejected={incomplete:0,late:0,identityConflict:0,forecastConflict:0,missingGrade:0,gradeConflict:0};
 // Audit same-original-clock frozen probabilities even if the other model
 // is missing or a different V5 revision was present in a later snapshot.
 for(const s of snapshots)for(const x of s.rows??[]){
  if(x.secondarySource===true||!["PrizePicks","Underdog"].includes(x.platform)||!["NBA","NHL","NFL"].includes(x.sport)||!x.market||!x.tier||!x.offerId||!Number.isFinite(x.line))continue;
  if(!(dt(x.asOf)<=dt(s.readbackAt)&&dt(s.readbackAt)<dt(x.startAt)-900000)){rejected.late++;continue;}
  const k=Q.gradeJoinKey(x);
  // A repeated original-clock row may omit some models or identity fields.
  // Bind the explicit identity evidence from all such rows, independently of
  // their probabilities. Legacy missing fields alone are not a conflict;
  // two explicit unequal identities, or a grade contradicting one, are.
  for(const f of identityFields)if(present(x[f])){
   const q=identities.get(k)??identities.set(k,{}).get(k),v=String(x[f]);
   if(q[f]!==undefined&&q[f]!==v)q.conflict=true;else q[f]=v;
  }
  for(const m of models.slice(0,4)){const p=x.pHigher?.[m],v=s.revisions?.[m];if(!rev(v)||!valid(p))continue;const id=JSON.stringify([k,m,v]),o=frozen.get(id);if(!o)frozen.set(id,{p,meta:meta(x)});else if(o.p!==p||o.meta!==meta(x)){o.conflict=true;o.conflictMask=(o.conflictMask??0)|(o.p!==p?1:0)|(o.meta!==meta(x)?2:0);}}
  const revisions=models.map(m=>m==="v5"?s.v5?.revision:s.revisions?.[m]);
  if(!revisions.every(rev)||!models.every(m=>valid(x.pHigher?.[m]))){rejected.incomplete++;continue;}
  const gk=JSON.stringify([x.platform,x.sport,x.tier,x.market,...revisions]),g=groups.get(gk)??groups.set(gk,new Map()).get(gk);
  const id=JSON.stringify([x.offerId,x.line,dt(x.startAt)]),old=g.get(id),candidate={x,k,revisions,at:dt(x.asOf),readback:dt(s.readbackAt)};
  if(!old||candidate.at<old.at){g.set(id,candidate);continue;}
  if(candidate.at===old.at){
   if(meta(x)!==meta(old.x)||(candidate.readback===old.readback&&models.some(m=>x.pHigher[m]!==old.x.pHigher[m]))){
    old.conflict=true;
    if(meta(x)!==meta(old.x))old.metadataConflict=true;
    if(candidate.readback===old.readback)for(let i=0;i<models.length;i++)if(x.pHigher[models[i]]!==old.x.pHigher[models[i]])old.sameReadbackConflictMask=(old.sameReadbackConflictMask??0)|(1<<i);
    continue;
   }
   if(!old.conflict&&candidate.readback<old.readback)g.set(id,candidate);
  }
 }
 const out=[];
 for(const [gk,g] of groups){
  const [platform,sport,tier,market,...revisions]=JSON.parse(gk),games=new Set(),slates=new Set(),cells=[],reasons={},groupConflictDetails=conflictDetails(),bump=k=>{reasons[k]=(reasons[k]??0)+1;};
  for(const z of g.values()){
   const {x,k}=z;
   const identity=identities.get(k);
   if(identity?.conflict){rejected.identityConflict++;bump("identityConflict");continue;}
   if(z.conflict||models.slice(0,4).some((m,i)=>frozen.get(JSON.stringify([k,m,revisions[i]]))?.conflict)){
    rejected.forecastConflict++;bump("forecastConflict");
    // Multiple cause tags may apply to one already-quarantined cohort row.
    // Count only existing rejected rows, never source identifiers or values.
    for(let i=0;i<models.length;i++){
     const m=models[i],mask=i<4?frozen.get(JSON.stringify([k,m,revisions[i]]))?.conflictMask:0;
     if(mask&1)for(const d of [forecastConflictDetails,groupConflictDetails])countConflict(d,"frozenProbability",m);
     if(mask&2)for(const d of [forecastConflictDetails,groupConflictDetails])countConflict(d,"frozenMetadata",m);
     if(z.sameReadbackConflictMask&(1<<i))for(const d of [forecastConflictDetails,groupConflictDetails])countConflict(d,"sameReadbackProbability",m);
    }
    if(z.metadataConflict)for(const d of [forecastConflictDetails,groupConflictDetails])d.sameClockMetadata++;
    continue;
   }
   const v=grade.get(k);if(!v){rejected.missingGrade++;bump("missingGrade");continue;}if(v.conflict){rejected.gradeConflict++;bump("gradeConflict");continue;}
   const r=v.row,reason=Q.gradeIdentityReason(x,r)||Q.gradeOutcomeReason(x,r);
   if(identity&&identityFields.some(f=>identity[f]!==undefined&&(!present(r[f])||String(r[f])!==identity[f]))){bump("identityMismatch");continue;}
   if(reason){bump(reason);continue;}const h=Q.baselineOf(x,r);if(!valid(h)){bump("missingBaseline");continue;}
   const y=Number(r.outcome==="higher"),ps=models.map(m=>x.pHigher[m]),sides=Array.isArray(r.sides)?r.sides.filter(s=>["Higher","Lower"].includes(s)&&(r.sideTiers?.[s]??r.tier)===tier):[];
   const eligible=ps.every(p=>p!==.5&&sides.includes(p>.5?"Higher":"Lower"));
   cells.push({ps,h,y,eligible});games.add(String(r.eventId));slates.add(Q.pacificSlate(x.startAt));
  }
  const metrics=(rows,model)=>{if(!rows.length)return {rows:0,hits:0,hitRate:null,brier:null,logLoss:null,ece:null};const xs=rows.map(x=>({p:model==="historical"?x.h:x.ps[models.indexOf(model)],y:x.y})),n=xs.length,hits=xs.filter(x=>x.p!==.5&&Number(x.p>.5)===x.y).length;return {rows:n,hits,hitRate:r5(hits/n),brier:r5(xs.reduce((s,x)=>s+(x.p-x.y)**2,0)/n),logLoss:r5(xs.reduce((s,x)=>{const p=Math.max(.000001,Math.min(.999999,x.p));return s-(x.y*Math.log(p)+(1-x.y)*Math.log(1-p));},0)/n),ece:r5(Q.ece(xs))};};
  const offered=cells.filter(x=>x.eligible);
  out.push({platform,sport,tier,market,revisions:Object.fromEntries(models.map((m,i)=>[m,revisions[i]])),candidates:g.size,decided:cells.length,games:games.size,slates:slates.size,reasons,forecastConflictDetails:groupConflictDetails,allDecisionProbability:Object.fromEntries([...models,"historical"].map(m=>[m,metrics(cells,m)])),commonOfferedSideDecisions:offered.length,commonOfferedSideMetrics:Object.fromEntries(models.map(m=>[m,metrics(offered,m)]))});
 }
 return {kind:"public_v1_v5_common_snapshot_research_v1",researchOnly:true,modelApproved:false,rule:"Same original offer, earliest appearance per exact threshold and revision tuple before game; conflicting frozen probabilities and grade identity quarantined. V5 revisions not pooled. Directional hit rates in allDecisionProbability are diagnostic, not offered-side picks.",rejected,forecastConflictDetails,groups:out};
}
module.exports={audit};

