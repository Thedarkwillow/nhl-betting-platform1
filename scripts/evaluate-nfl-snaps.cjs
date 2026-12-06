"use strict";
// Chronological evaluation of offensive-snap forecasts from participation data (FTN Data via nflverse, CC-BY-SA 4.0).
// Input is a transient intermediate; only aggregate accuracy metrics are emitted. No player-game rows are written or published.
const fs=require("node:fs");
const {list,readVerified}=require("./evaluate-playing-time.cjs"),{evaluate}=require("../src/playing-time-evaluation.cjs");
const ATTRIBUTION="Participation data: FTN Data via nflverse, licensed CC-BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). Aggregate accuracy statistics only; no rows redistributed.";
function schedule(){const v=readVerified(list("research/pickfinder-public-nfl-v1/season")),m=new Map();
 for(const {doc:d} of v.docs){if(d.kind!=="nflverse_public_native_history_v1")continue;for(const g of d.games||[])m.set(g.gameId,g.startAt);}return m;}
function summarize(r){if(r.status!=="evaluated")return {status:r.status,reasons:r.reasons};const h=r.candidates.holdout,p=k=>({mae:h[k].all.mae,rmse:h[k].all.rmse,bias:h[k].all.bias});
 return {status:r.status,holdoutRows:r.holdout.rows,holdoutPlayers:r.holdout.players,selected:r.selected.candidate,L5:p("L5"),L20:p("L20"),incumbent:p("INCUMBENT_L10_L5"),L5MinusL20Mae:r.recentVsLongBaseline.meanMaeDifference,ci95:r.recentVsLongBaseline.ci95};}
function evaluateSnaps(snaps,sched){
 const rows=[];let unscheduled=0;for(const [g,id,n] of snaps.rows){const t=sched.get(g);if(!t){unscheduled++;continue;}rows.push({playerId:id,eventId:g,startAt:t,value:n});}
 const out={};for(const [label,o] of [["allOffensivePlayers",{}],["regulars_priorMeanAtLeast20",{minPriorMean:20}]]){
  const a=evaluate(rows,o),b=evaluate(rows,{...o,maxAgeDays:90});out[label]={primary:summarize(a),limited90Days:summarize(b),
   robust:a.status==="evaluated"&&b.status==="evaluated"&&a.recentVsLongBaseline.ci95[1]<0&&b.recentVsLongBaseline.ci95[1]<0};}
 return {kind:"nfl_offensive_snap_evaluation_v1",retrospectiveOnly:true,prospectiveProjectionsRecorded:0,productionPromoted:false,attribution:ATTRIBUTION,
  scope:"offensive plays on field per participation data; conditional on appearing; games without an archived schedule entry excluded",rowsUsed:rows.length,rowsWithoutSchedule:unscheduled,results:out,
  caveats:["The 90-day limited comparison is a robustness check; windows are over recorded appearances.","Selected candidate sits at the grid edge (L3) in this sample; do not read it as an optimum.","Retrospective only; nothing promoted."]};
}
if(require.main===module){const r=evaluateSnaps(JSON.parse(fs.readFileSync(process.argv[2],"utf8")),schedule());console.log(JSON.stringify(r,null,1));}
module.exports={evaluateSnaps,ATTRIBUTION};
