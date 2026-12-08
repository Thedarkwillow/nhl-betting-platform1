"use strict";
// Daily automated improvement cycle (read-only). After grading and the nightly challenger evaluation, it reads the
// published aggregate reports and states: what was newly graded, where the untouched reserve stands, which feature
// groups helped or hurt on development data, which scopes lacked coverage or identity, and the next actions.
// It never changes a model, a forecast or a gate: proposed changes are built on development data and can only be
// judged on a later untouched reserve.
const fs=require("node:fs"),path=require("node:path");
const KIND="daily_improvement_cycle_v1";
const read=(root,f)=>{try{return JSON.parse(fs.readFileSync(path.join(root,f),"utf8"));}catch{return null;}};

function compose({grades,challengers,multisport,esports},{generatedAt}){
 const out={kind:KIND,generatedAt,researchOnly:true,modelApproved:false,promotionEligible:false,paidRequests:0,
  rule:"No model, forecast or gate is changed automatically. Changes are developed on already-inspected data and judged only on a later untouched reserve.",
  grading:null,reserve:null,calibration:null,features:null,coverage:null,actions:[]};
 const act=(priority,area,text)=>out.actions.push({priority,area,text});
 if(grades?.byCohort){
  const cohorts=Object.entries(grades.byCohort).sort(([a],[b])=>a<b?-1:1).map(([k,v])=>({cohort:k,rows:v.overall?.rows??0,decided:v.overall?.decided??0,pending:v.overall?.pending??0,
   noDirection:v.overall?.noDirection??0,hitRate:v.overall?.hitRate??null,brier:v.overall?.brier??null}));
  const o=grades.overall??{};
  out.grading={cohorts,cumulative:{rows:o.rows??0,correct:o.correct??0,incorrect:o.incorrect??0,push:o.push??0,pending:o.pending??0,noDirection:o.noDirection??0,hitRate:o.hitRate??null},
   noDirectionReasons:o.noDirectionReasons??null};
  const pend=cohorts.filter(c=>c.pending>0);
  if(pend.length)act(2,"grading",pend.map(c=>c.cohort+": "+c.pending+" pending").join("; ")+". Check for missing finals before the next cycle; missing statistics are never counted as voids.");
 }else act(1,"grading","Graded performance report unavailable.");
 if(challengers){
  const r=challengers.prospectiveReserve;
  out.reserve=r?{opensFrom:r.opensFrom??null,status:r.status??null,untouched:r.untouched===true,slates:r.holdoutSlates??0,rows:r.rows?.holdout??0,needsSlates:10,needsRows:300}:{status:"not_reported"};
  if(r&&r.untouched===false)act(1,"evaluation","The model changed after the reserve opened; open a new reserve on later slates before judging the change.");
  else if(r)act(3,"evaluation","Reserve "+(r.holdoutSlates??0)+"/10 slates and "+(r.rows?.holdout??0)+"/300 rows; no qualification claim until both are met.");
  const cal=challengers.fullContextDistribution?.calibration;
  out.calibration=cal?{status:cal.status??null,rows:cal.rows??null,slates:cal.slates??null}:null;
  if(cal&&cal.status!=="fitted")act(2,"calibration","Calibration "+String(cal.status).replaceAll("_"," ")+" ("+(cal.rows??0)+" rows over "+(cal.slates??0)+" days; needs 300 over 3).");
  const ab=challengers.fullContextDistribution?.ablation??{};
  const groups=Object.entries(ab).filter(([,v])=>v&&Number.isFinite(v.helpsBy)).map(([k,v])=>({group:k,rows:v.rows,helpsBy:v.helpsBy}));
  out.features={basis:"development evidence (already-inspected rolling holdout); positive helpsBy means removing the group worsens Brier",
   helping:groups.filter(g=>g.helpsBy>0).sort((a,b)=>b.helpsBy-a.helpsBy),hurting:groups.filter(g=>g.helpsBy<0).sort((a,b)=>a.helpsBy-b.helpsBy)};
  for(const g of out.features.hurting)act(3,"features","Feature group "+g.group+" worsened development Brier by "+Math.abs(g.helpsBy).toFixed(5)+"; candidate for regularization or removal in the next model revision (judge on a new reserve).");
 }else act(1,"evaluation","Challenger evaluation unavailable.");
 if(multisport){
  const gaps=(multisport.coverage??[]).filter(c=>c.status!=="research_evaluated").map(c=>c.platform+" "+c.sport+": "+String(c.status).replaceAll("_"," "));
  const identity=(multisport.results??[]).map(x=>{const t=Object.values(x.byTier??{}).reduce((a,v)=>({eligible:a.eligible+(v.eligible??0),matched:a.matched+(v.matched??0)}),{eligible:0,matched:0});
   return {scope:x.platform+" "+x.sport,eligible:t.eligible,matched:t.matched};}).filter(x=>x.eligible>0);
  out.coverage={gaps,identity};
  for(const x of identity)if(x.matched===0)act(1,"identity",x.scope+": 0 of "+x.eligible+" eligible rows matched an identity event.");
 }
 if(esports?.results){
  out.esports=Object.fromEntries(Object.entries(esports.results).map(([s,r])=>[s,{matches:r.matches,evaluated:r.evaluatedMatches,
   modelLogScore:r.models?.model?.meanLogScore??null,recentLogScore:r.models?.recentAverage?.meanLogScore??null,gainCI:r.modelVsRecentAverage?.ci95??null}]));
  for(const [s,r] of Object.entries(out.esports))if((r.evaluated??0)<30)act(3,"esports",s+": "+(r.evaluated??0)+" evaluated matches; keep collecting before drawing conclusions.");
 }
 out.actions.sort((a,b)=>a.priority-b.priority);
 return out;
}
function validatePublic(x){
 if(x?.kind!==KIND||x.modelApproved!==false||x.promotionEligible!==false||x.paidRequests!==0||/"(playerId|eventId|offerId|matchId|player)"/.test(JSON.stringify(x)))throw Error("improvement_cycle_contract");
 return true;
}
if(require.main===module){
 const target=process.argv[2];if(target!=="data/daily-improvement-cycle.json")throw Error("invalid_output");
 const root=path.join(__dirname,"..");
 const out=compose({grades:read(root,"data/paper-grade-performance.json"),challengers:read(root,"data/model-challenger-evaluation.json"),
  multisport:read(root,"data/multisport-board-model-research.json"),esports:read(root,"data/esports-kill-model-evaluation.json")},{generatedAt:new Date().toISOString()});
 validatePublic(out);fs.writeFileSync(target,JSON.stringify(out)+"\n");
 console.log(JSON.stringify({actions:out.actions,reserve:out.reserve,calibration:out.calibration}));
}
module.exports={KIND,compose,validatePublic};
