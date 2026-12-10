"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const S=require("../scripts/publish-context-screening.cjs"),P=require("../assets/context-screening-panel.js");
test("screening aggregates by sport and market without identifiers; panel renders",()=>{
 const decisions=Array.from({length:6},(_,i)=>({sport:"NHL",market:"sog",offerId:"o"+i,hold:i<2,score:i<2?0.5:1,contextStatus:"fresh",reasons:i<2?["weak_market"]:[],goalieStatus:"opponent_goalie_confirmed"}));
 const r=S.report({decisions,decidedAt:"2026-12-10T19:00:00Z",readbackAt:"2026-12-10T19:00:05Z",evidence:{}},{generatedAt:"2026-12-10T19:01:00Z"});
 a.equal(r.overall.forecasts,6);a.equal(r.bySport.NHL.held,2);a.equal(r.byMarket["NHL|sog"].meanCompleteness,0.833);a.ok(S.validatePublic(r));
 a.match(P.html(r),/6<\/strong> open frozen Standard forecasts/);a.match(P.html(null),/not available/);
});
