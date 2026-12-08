"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs");
const panel=require("../assets/paper-grade-performance-panel.js");
const {summarize}=require("../src/paper-grade-performance.cjs");
const row=(o={})=>({platform:"PrizePicks",sport:"NHL",market:"shots",period:"full_game",eventId:"e",playerId:"p",line:2.5,tier:"standard",model:"m",sides:["Higher","Lower"],
 asOf:"2026-12-06T14:00:00Z",probability:{higher:.4,lower:.6,tie:0},baseline:{higher:.5,lower:.5,tie:0},outcome:"lower",...o});
test("panel accepts only the published contract and renders counts without identifiers",()=>{
 const d=summarize([row(),row({playerId:"q",outcome:"higher"}),row({playerId:"r",outcome:"pending"})],{generatedAt:"2026-12-07T00:00:00Z"});
 const m=panel.viewModel(d);a.equal(m.available,true);a.equal(m.overall.correct,1);a.equal(m.overall.pending,1);
 const html=panel.html(m);a.match(html,/unique forecasts/);a.match(html,/not platform settlements/);a.equal(/offerId|playerId/.test(html),false);
 a.equal(panel.viewModel({...d,modelApproved:true}).available,false);
 a.equal(panel.viewModel(null).available,false);
 a.equal(panel.viewModel({...d,kind:"other"}).available,false);
});
test("labels are escaped and the page wires the panel, stylesheet and a mobile viewport",()=>{
 const m=panel.viewModel({...summarize([row({sport:"<img onerror=1>"})],{generatedAt:"2026-12-07T00:00:00Z"})});
 a.equal(panel.html(m).includes("<img onerror"),false);
 const index=fs.readFileSync(__dirname+"/../index.html","utf8");
 a.match(index,/id="paperGradePerformance"/);a.match(index,/paper-grade-performance-panel\.js/);a.match(index,/paper-grade-performance-panel\.css/);a.match(index,/name="viewport"/);
 a.match(fs.readFileSync(__dirname+"/../assets/paper-grade-performance-panel.css","utf8"),/max-width:640px/);
});
test("panel shows the hit rate excluding Demons when published",()=>{
 const p=require("../assets/paper-grade-performance-panel.js");
 const cellv={rows:2,correct:1,incorrect:1,push:0,void:0,pending:0,noDirection:0,hitRate:0.5,brier:0.25,pairedBaseline:{}};
 const h=p.html(p.viewModel({kind:"public_paper_grade_performance_v1",modelApproved:false,originalPlatformVerified:false,calibrated:false,generatedAt:"2026-12-07T00:00:00Z",deduplication:{uniqueForecasts:2},overall:cellv,overallExcludingDemons:cellv,bySport:{},byPlatform:{},byTier:{},byMarket:{},byDirection:{},byConfidence:{},byModel:{}}));
 if(!/Excluding Demons/.test(h))throw Error("missing excluding-demons line");
});
test("secondary NBA report renders with an explicit non-native label and rejects native claims",()=>{
 const p=require("../assets/paper-grade-performance-panel.js");
 const c={rows:1,correct:1,incorrect:0,push:0,void:0,pending:0,noDirection:0,hitRate:1,brier:0.2,pairedBaseline:{}};
 const d={kind:"public_nba_secondary_threshold_performance_v1",secondarySource:true,nativeOffersVerified:false,platformSettlementVerified:false,modelApproved:false,originalPlatformVerified:false,calibrated:false,generatedAt:"2026-12-07T00:00:00Z",deduplication:{uniqueForecasts:1},overall:c,bySport:{},byPlatform:{},byTier:{},byMarket:{},byDirection:{},byConfidence:{},byModel:{}};
 if(!/not native PrizePicks or Underdog/.test(p.html(p.viewModel(d))))throw Error("label missing");
 if(p.viewModel({...d,nativeOffersVerified:true}).available!==false)throw Error("native claim accepted");
});
test("panel lists each frozen cohort separately with Standard-only and Demon-excluded rows",()=>{
 const p=require("../assets/paper-grade-performance-panel.js");
 const c={rows:2,correct:1,incorrect:1,push:0,void:0,pending:0,decided:2,hitRate:0.5,brier:0.25};
 const m=p.viewModel({kind:"public_paper_grade_performance_v1",modelApproved:false,originalPlatformVerified:false,calibrated:false,generatedAt:"2026-12-07T00:00:00Z",
  overall:c,deduplication:{uniqueForecasts:2},byCohort:{"2026-12-06T09":{overall:c,standardOnly:c,overallExcludingDemons:c},"2026-12-05T09":{overall:c}}});
 const rows=m.sections.find(([t])=>t==="Frozen cohort")[1];
 a.deepEqual(rows.map(r=>r.label),["2026-12-06 09:00 PT","2026-12-06 09:00 PT · Standard only","2026-12-06 09:00 PT · excluding Demons","2026-12-05 09:00 PT"]);
 a.match(p.html(m),/By Frozen cohort/);
});
test("panel explains no-direction rows as graded and never voids",()=>{
 const p=require("../assets/paper-grade-performance-panel.js");
 const {summarize}=require("../src/paper-grade-performance.cjs");
 const base={platform:"PrizePicks",sport:"NHL",market:"points",period:"full_game",eventId:"e",line:1.5,tier:"demon",model:"m",sides:["Higher"],asOf:"2026-12-07T17:00:00Z",probability:{higher:0.2,lower:0.8,tie:0},baseline:{higher:0.5,lower:0.5,tie:0}};
 const s=summarize([{...base,playerId:"a",outcome:"lower"},{...base,playerId:"b",outcome:"higher"}],{generatedAt:"2026-12-08T00:00:00Z"});
 const html=p.html(p.viewModel?p.viewModel(s):s);
 a.match(html,/2 graded forecasts have no scored direction/);a.match(html,/not voids/);a.match(html,/won 1 and lost 1/);
});
