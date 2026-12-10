"use strict";
// Public context-completeness screening by sport and market from the latest immutable hold decisions (counts only).
const fs=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {readHolds}=require("./context-holds.cjs");
const KIND="public_context_screening_v1";
function summarize(doc){
 const cell=()=>({forecasts:0,held:0,scoreSum:0,fresh:0,reasons:{},goalie:{},teammateOut:0,teammateShift:0,teammateNew:0});
 const all=cell(),bySport={},byMarket={};
 for(const d of doc.decisions){
  for(const c of [all,bySport[d.sport]??=cell(),byMarket[d.sport+"|"+d.market]??=cell()]){
   c.forecasts++;if(d.hold)c.held++;if(d.teammateImpact?.teammatesOut)c.teammateOut++;if(d.teammateImpact?.shift)c.teammateShift++;if(d.teammateImpact?.newAbsences)c.teammateNew++;c.scoreSum+=d.score;if(d.contextStatus!=="degraded")c.fresh++;
   for(const r of d.reasons??[])c.reasons[r]=(c.reasons[r]??0)+1;
   if(d.sport==="NHL"&&d.goalieStatus)c.goalie[d.goalieStatus]=(c.goalie[d.goalieStatus]??0)+1;}
 }
 const out=c=>({forecasts:c.forecasts,held:c.held,heldShare:c.forecasts?Math.round(c.held/c.forecasts*1e4)/1e4:null,
  meanCompleteness:c.forecasts?Math.round(c.scoreSum/c.forecasts*1e3)/1e3:null,freshContextShare:c.forecasts?Math.round(c.fresh/c.forecasts*1e4)/1e4:null,
  reasons:c.reasons,withTeammateOut:c.teammateOut,withNewTeammateAbsence:c.teammateNew,teammateShiftSignals:c.teammateShift,...(Object.keys(c.goalie).length?{nhlGoalieReports:c.goalie}:{})});
 return {overall:out(all),bySport:Object.fromEntries(Object.entries(bySport).map(([k,v])=>[k,out(v)])),
  byMarket:Object.fromEntries(Object.entries(byMarket).filter(([,v])=>v.forecasts>=5).map(([k,v])=>[k,out(v)]))};
}
function report(doc,{generatedAt}){
 return {kind:KIND,generatedAt,researchOnly:true,modelApproved:false,decidedAt:doc.decidedAt,readbackAt:doc.readbackAt,evidenceObservedAt:doc.evidence,
  completenessChecks:"identity verified; availability (official NBA report, ESPN injuries); prior appearances >= 10; market not weak on earlier graded forecasts; NHL: reported starting goalie (ESPN probables)",
  caution:"Screening of open frozen Standard forecasts. Not held does not mean qualified; held vs kept is being graded.",
  ...summarize(doc)};
}
function validatePublic(x){if(x?.kind!==KIND||x.modelApproved!==false||/"(playerId|eventId|offerId|player|team|name)"/.test(JSON.stringify(x)))throw Error("context_screening_contract");return true;}
module.exports={summarize,report,validatePublic,KIND};
if(require.main===module)(async()=>{const file=process.argv[2];if(file!=="data/context-screening.json")throw Error("invalid_output");
 const a=archiveFrom(process.env),t=Date.now(),docs=await readHolds(a,dayClock(t).date);
 if(!docs.length){console.log(JSON.stringify({status:"no_decisions_today"}));process.exitCode=2;return;}
 const latest=docs.sort((x,y)=>Date.parse(x.readbackAt)-Date.parse(y.readbackAt)).at(-1),r=report(latest,{generatedAt:new Date(t).toISOString()});
 validatePublic(r);fs.writeFileSync(file,JSON.stringify(r)+"\n");console.log(JSON.stringify({overall:r.overall,bySport:r.bySport}));
})().catch(e=>{console.error(JSON.stringify({status:"context_screening_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
