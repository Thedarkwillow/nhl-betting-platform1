"use strict";
// Why does the replayed COD model differ from the frozen one? (read-only; aggregates only; no external requests)
// Every prospective graded COD forecast is rebuilt with the forecast code itself, at its own forecast clock, from:
//  archivedByFreeze : match documents that had already been collected when the forecast was made;
//  archivedNow      : all documents collected since, still limited to matches that started before the forecast.
// Neither rebuild holds the recent rows embedded in the match pages, because those pages were not archived. What
// archivedByFreeze fails to reproduce is therefore page rows (or a code change, counted under modelRevisions), and the step
// from archivedByFreeze to archivedNow is matches collected later. Frozen forecasts and grades are never changed.
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const C=require("../src/esports-cod-offers.cjs");
const E=require("./evaluate-esports-edge-challenger.cjs");
const KIND="esports_cod_replay_gap_v1",dt=Date.parse;
const rd=v=>Math.round(v*1e4)/1e4,avg=a=>a.length?rd(a.reduce((s,x)=>s+x,0)/a.length):null;
const observedBy=(docs,t)=>docs.filter(d=>dt(d?.observedAt??"")<=t);

function summarize(list,frozenOf=x=>x.frozen,rebuiltOf=x=>x.rebuilt){
 const diff=list.map(x=>rebuiltOf(x).model.mean-frozenOf(x).model.mean);
 return {rows:list.length,meanDifference:avg(diff),meanAbsoluteDifference:avg(diff.map(Math.abs)),within005:diff.filter(d=>Math.abs(d)<=0.05).length,
  alpha:avg(list.map(x=>rebuiltOf(x).model.alpha)),leagueMean:avg(list.map(x=>rebuiltOf(x).leagueAverage.mean)),priorMaps:avg(list.map(x=>rebuiltOf(x).priorMaps))};
}
function describe(rows){
 const groups=x=>C.score(x).all??null,as=(x,f)=>({group:"all",result:{status:"graded",outcome:x.q.outcome},forecast:f});
 const same=rows.filter(x=>x.archivedByFreeze&&x.archivedNow);
 const swap=(x,mean,alpha)=>({model:C.sides(mean,alpha,x.q.line)});
 return {rows:rows.length,comparedRows:same.length,matches:new Set(same.map(x=>x.q.matchId)).size,
  actualMean:avg(same.map(x=>x.q.actual)),lineMean:avg(same.map(x=>x.q.line)),
  frozen:{modelMean:avg(same.map(x=>x.q.forecast.model.mean)),alpha:avg(same.map(x=>x.q.forecast.model.alpha)),leagueMean:avg(same.map(x=>x.q.forecast.leagueAverage.mean)),priorMaps:avg(same.map(x=>x.q.forecast.priorMaps)),score:groups(same.map(x=>as(x,x.q.forecast)))},
  ...Object.fromEntries(["archivedByFreeze","archivedNow"].map(k=>[k,{...summarize(same,x=>x.q.forecast,x=>x[k]),score:groups(same.map(x=>as(x,x[k]))),
   // Frozen mean with the rebuilt dispersion, and the reverse: which of the two moves the score.
   scoreFrozenMean:groups(same.map(x=>as(x,swap(x,x.q.forecast.model.mean,x[k].model.alpha)))),scoreFrozenAlpha:groups(same.map(x=>as(x,swap(x,x[k].model.mean,x.q.forecast.model.alpha))))}]))};
}
function rebuild(queries,docs){
 const out=[],clocks=[],times=[...new Set(queries.map(q=>q.t))].sort((x,y)=>x-y);
 for(const t of times){const sets={archivedByFreeze:observedBy(docs,t),archivedNow:docs},fits={};
  for(const [k,d] of Object.entries(sets)){const m=C.historyMatches(d,[],t);fits[k]={m,fit:C.fitState(m)};}
  const mine=queries.filter(q=>q.t===t);clocks.push({at:new Date(t).toISOString(),rows:mine.length,modelRevision:mine[0].modelRevision,frozenMatches:mine[0].history?.matches??null,frozenFullMatches:mine[0].history?.fullMatches??null,
   archivedByFreeze:fits.archivedByFreeze.m.length,archivedNow:fits.archivedNow.m.length});
  for(const q of mine){const row={q};
   for(const [k,{m,fit}] of Object.entries(fits)){const f=C.forecastOffer(fit,m,{playerId:Number(q.player.slice(3)),opponentId:q.oppId,maps:q.maps,modes:q.modes,line:q.line});row[k]=f.status==="forecast"?f:null;}
   out.push(row);}}
 return {rows:out,clocks};
}
function validatePublic(x){if(x.kind!==KIND||x.researchOnly!==true||/"(matchId|playerId|player|teamId|oppId|offerKey|projectionId)"/.test(JSON.stringify(x)))throw Error("cod_replay_gap_contract");return x;}
async function run(a,{docs}={}){
 const {queries,report}=await E.gradedQueries(a,"COD");
 const list=(docs??(await require("./evaluate-esports-kill-models.cjs").codDocs(a)).docs);
 const {rows,clocks}=rebuild(queries.filter(q=>q.forecast?.model&&q.forecast?.leagueAverage),list);
 return validatePublic({kind:KIND,researchOnly:true,paidRequests:0,forecasts:report,documents:list.length,documentsWithoutObservedAt:list.filter(d=>!Number.isFinite(dt(d?.observedAt??""))).length,
  modelRevisions:new Set(clocks.map(c=>c.modelRevision)).size,clocks,...describe(rows)});
}
if(require.main===module)run(archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r)))
 .catch(e=>{console.error(JSON.stringify({status:"cod_replay_gap_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={KIND,run,rebuild,describe,observedBy,validatePublic};
