"use strict";
// Independent, chronological research on actual feature sidecars only.
// This never produces an issued forecast, an approval or a production weight.
const Q=require("./model-qualification.cjs"),dt=Date.parse;
const GATE=Object.freeze({rows:300,games:30,slates:10}),MIN=900000;
const validP=p=>Number.isFinite(p)&&p>=0&&p<=1,rev=x=>/^[a-f0-9]{16}$/.test(x??"");
const mean=xs=>xs.reduce((s,x)=>s+x,0)/xs.length;
const metrics=xs=>({rows:xs.length,games:new Set(xs.map(x=>x.game)).size,slates:new Set(xs.map(x=>x.slate)).size});
const meets=xs=>Object.entries(GATE).every(([k,v])=>metrics(xs)[k]>=v)&&new Set(xs.map(x=>x.y)).size===2;
const factors=Object.freeze({
 nbaPersonalFoulsPer36:["NBA","nba_observed_personal_fouls_per36","player","personalFoulsPer36"],
 nhlUnblockedPerGame:["NHL","nhl_observed_shot_quality_and_opponent_defense","player","unblockedPerGame"],
 nhlBlockedPerGame:["NHL","nhl_observed_shot_quality_and_opponent_defense","player","blockedPerGame"],
 nhlMissedPerGame:["NHL","nhl_observed_shot_quality_and_opponent_defense","player","missedPerGame"],
 nhlHighDangerPerGame:["NHL","nhl_observed_shot_quality_and_opponent_defense","player","geometricHighDangerPerGame"],
 nhlChronologicalXgPerGame:["NHL","nhl_observed_shot_quality_and_opponent_defense","player","chronologicalXgPerGame"],
 nhlOpponentUnblockedPerGame:["NHL","nhl_observed_shot_quality_and_opponent_defense","opponent","allowedUnblockedPerGame"],
 nhlOpponentHighDangerPerGame:["NHL","nhl_observed_shot_quality_and_opponent_defense","opponent","allowedGeometricHighDangerPerGame"]
});
const clip=p=>Math.min(.999999,Math.max(.000001,p));
const apply=(p,x,m,s,b)=>b===0?p:1/(1+Math.exp(-(Math.log(clip(p)/(1-clip(p)))+b*Math.max(-3,Math.min(3,(x-m)/s)))));
function byGame(xs,fn){
 const g=new Map();for(const x of xs)(g.get(x.game)??g.set(x.game,[]).get(x.game)).push(fn(x));
 return [...g.values()].map(mean);
}
const loss=(p,y,kind)=>kind==="brier"?(p-y)**2:-(y*Math.log(clip(p))+(1-y)*Math.log(1-clip(p)));
function compare(xs,pred,base,kind){
 const cs=byGame(xs,x=>loss(pred(x),x.y,kind)-loss(x[base],x.y,kind)),m=mean(cs);
 // Clustered descriptive interval, not a promotion test. Report only;
 // correlated factors, markets and repeated research runs are not independent.
 const se=Math.sqrt(cs.reduce((s,v)=>s+(v-m)**2,0)/(cs.length-1)/cs.length);
 return {gameMeanDelta:m,approximate95:[m-2.05*se,m+2.05*se]};
}
function fit(rows){
 const dates=[...new Set(rows.map(x=>x.slate))].sort();
 const i=Math.floor(dates.length*.4),j=Math.floor(dates.length*.7);
 const v=rows.filter(x=>x.slate>=dates[i]&&x.slate<dates[j]),h=rows.filter(x=>x.slate>=dates[j]);
 const vc=v.length?Math.min(...v.map(x=>x.capture)):Infinity,hc=h.length?Math.min(...h.map(x=>x.capture)):Infinity;
 const t=rows.filter(x=>x.slate<dates[i]&&x.final<vc),validation=v.filter(x=>x.final<hc);
 const counts={training:metrics(t),validation:metrics(validation),holdout:metrics(h)};
 const held=status=>({status,counts,validatedWeight:null,productionWeight:0});
 if(![t,validation,h].every(meets))return held("insufficient_independent_chronological_evidence");
 const center=mean(byGame(t,x=>x.value)),scale=Math.sqrt(mean(byGame(t,x=>(x.value-center)**2)));
 if(!Number.isFinite(scale)||scale<=1e-9)return held("constant_training_factor");
 let best=0,bestLoss=Infinity;
 for(const b of [0,-.05,.05,-.1,.1,-.2,.2,-.35,.35,-.5,.5]){
  const score=mean(byGame(t,x=>loss(apply(x.v5,x.value,center,scale,b),x.y,"brier")));
  if(score<bestLoss-1e-12){best=b;bestLoss=score;}
 }
 if(best===0)return held("training_selected_zero");
 const pred=x=>apply(x.v5,x.value,center,scale,best);
 const test=xs=>Object.fromEntries(["v5","v4"].flatMap(base=>["brier","logLoss"].map(kind=>[base+"_"+kind,compare(xs,pred,base,kind)])));
 const val=test(validation);
 if(!Object.values(val).every(v=>v.gameMeanDelta<0))return {...held("validation_did_not_improve_both_parents"),validation:val};
 const holdout=test(h),supported=Object.values(holdout).every(v=>v.approximate95[1]<0);
 return {...held(supported?"historical_holdout_support_only":"holdout_not_improved"),candidate:{logOddsPerTrainingSd:best,center,scale},validation:val,holdout};
}
const same=(x,y)=>["platform","sport","tier","market","offerId","asOf","line"].every(k=>x[k]===y[k])&&dt(x.startAt)===dt(y.startAt);
const time=(a,b)=>Number.isFinite(dt(a))&&dt(a)===dt(b);
function audit(evidence,snapshots,grades,{now=Date.now()}={}){
 const gs=Q.indexGrades(grades),parents=new Map(),originals=new Map(),groups=new Map(),rejected={};
 const bump=k=>rejected[k]=(rejected[k]??0)+1;
 for(const s of snapshots){
  if(typeof s.key!=="string")continue;
  if(rev(s.revisions?.v5_pregame)){
   const k=s.key; if(parents.has(k)){parents.set(k,null);continue;}
   parents.set(k,{doc:s,rows:new Map()});for(const x of s.rows??[]){const p=parents.get(k).rows,id=Q.gradeJoinKey(x);p.set(id,p.has(id)?null:x);}
  }else if(rev(s.revisions?.v4))for(const x of s.rows??[]){
   if(!validP(x.pHigher?.v4)||x.secondarySource||!(dt(x.asOf)<=dt(s.readbackAt)&&dt(s.readbackAt)<dt(x.startAt)-MIN))continue;
   const k=JSON.stringify([Q.gradeJoinKey(x),dt(s.readbackAt)]),o={row:x,revision:s.revisions.v4};
   if(originals.has(k)){const old=originals.get(k);if(!old||!same(old.row,x)||old.row.pHigher.v4!==x.pHigher.v4||old.revision!==o.revision)originals.set(k,null);}
   else originals.set(k,o);
  }
 }
 for(const z of evidence){
  const {row:x,captureAt,completedAt,readbackAt}=z,at=dt(captureAt),rd=dt(readbackAt),start=dt(x.startAt);
  if(!["PrizePicks","Underdog"].includes(x.platform)||!x.tier||!x.market||!x.offerId||!Number.isFinite(x.line)||
   !(dt(x.asOf)<=dt(x.parentReadbackAt)&&dt(x.parentReadbackAt)<=at&&at<=dt(completedAt)&&dt(completedAt)<=rd&&rd<start-MIN&&dt(x.feature?.availableAt)<at)){bump("timingOrIdentity");continue;}
  const p=parents.get(x.parentKey),pr=p?.rows.get(Q.gradeJoinKey(x));
  if(!pr||!same(x,pr)||!time(p.doc.readbackAt,x.parentReadbackAt)||!(dt(pr.asOf)<=dt(p.doc.clock)&&dt(p.doc.clock)<=dt(p.doc.completedAt)&&dt(p.doc.completedAt)<=dt(p.doc.readbackAt))||
   x.parentRevision!==p.doc.revisions.v5_pregame||!validP(x.parentV5)||!validP(x.parentV4)||pr.pHigher?.v5_pregame!==x.parentV5||pr.v4Archived!==x.parentV4){bump("parentMismatch");continue;}
  const o=originals.get(JSON.stringify([Q.gradeJoinKey(x),dt(pr.snapshotReadbackAt)]));
  if(!o||!same(o.row,x)||o.row.pHigher.v4!==x.parentV4||dt(pr.snapshotReadbackAt)>dt(p.doc.clock)){bump("originalV4Mismatch");continue;}
  const g=gs.get(Q.gradeJoinKey(x)),r=g?.row;
  if(!r||g.conflict||!x.playerId||!x.eventId||Q.gradeIdentityReason(x,r)||Q.gradeOutcomeReason(x,r)){bump("unverifiedGrade");continue;}
  const final=dt(r.actual===0&&r.settlement?.reason==="participated_no_stat_recorded"&&r.settlement?.rule==="participated_stat_absent_from_complete_official_final_is_zero"&&["espn_category_absent_team_total_reconciled","espn_team_score_below_three_official_total_zero"].includes(r.settlement?.verification)?r.settlement.resolvedAt:r.officialFinalAt);
  if(!(start<final&&final<now)){bump("finalClock");continue;}
  for(const [name,[sport,kind,side,field]] of Object.entries(factors)){
   if(x.sport!==sport||x.feature?.kind!==kind)continue;
   const value=x.feature[side]?.[field];if(!Number.isFinite(value)||value<0)continue;
   const k=JSON.stringify([x.platform,x.sport,x.tier,x.market,r.period,o.revision,x.parentRevision,name]);
   const group=groups.get(k)??groups.set(k,new Map()).get(k);
   const id=JSON.stringify([x.offerId,x.line,start]),cell={value,y:Number(r.outcome==="higher"),v5:x.parentV5,v4:x.parentV4,game:String(r.eventId),player:String(r.playerId),slate:Q.pacificSlate(x.startAt),capture:at,asOf:dt(x.asOf),readback:rd,final};
   const old=group.get(id);
   if(old&&(old.game!==cell.game||old.player!==cell.player||old.y!==cell.y)){old.conflict=true;continue;}
   if(!old||!old.conflict&&(cell.capture<old.capture||cell.capture===old.capture&&cell.asOf<old.asOf)){group.set(id,cell);continue;}
   if(cell.capture===old.capture&&cell.asOf===old.asOf&&(cell.value!==old.value||cell.v5!==old.v5||cell.v4!==old.v4))old.conflict=true;
  }
 }
 const results=[...groups].map(([k,rows])=>{const [platform,sport,tier,market,period,v4Revision,v5Revision,factor]=JSON.parse(k);return {platform,sport,tier,market,period,v4Revision,v5Revision,factor,...fit([...rows.values()].filter(x=>!x.conflict))};});
 return {kind:"v5_prior_profile_factor_research_v1",researchOnly:true,modelApproved:false,rule:"Chronological historical research only; no live coefficient until independently frozen prospective confirmation and multiplicity-aware joint review. Exact original V4 and V5 rescore revisions, official final, one earliest sidecar per threshold; train-only standardization, game-mean loss.",rejected,factors:Object.keys(factors),results};
}
module.exports={audit,fit,factors};
