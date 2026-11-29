"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {ROOT}=require("../scripts/build-current-prop-nfl-rush-context.cjs");
const {build}=require("../scripts/build-current-prop-identity-context.cjs");
const {makeRoleShadow}=require("../scripts/morning-nfl-role-shadow.cjs");
const {evaluate}=require("../src/morning-paper-calibration.cjs");
const at="2026-11-29T17:23:43.921Z";
const o={sport:"NFL",market:"rushing_yards",period:"full_game",playerId:"00-0038597",eventId:"2026_12_NO_CIN",team:"CIN",opponent:"NO",line:60.5,startAt:"2026-11-29T18:00:00Z"};
test("existing dated archive produces NFL running-back vs defense shadow without claiming rank",()=>{
 const e=build(ROOT,at).events, f=makeRoleShadow(ROOT,at,e),r=f(o);
 a.equal(r.position,"RB");a.equal(f({...o,market:"receiving_yards",line:20.5})?.position,"RB");a.ok(r.opponentAllowances.season.games>=4);
 a.ok(r.averageRecentOpportunities>0);a.equal(r.approved,false);
 a.equal(r.probability.tie,0);a.ok(Math.abs(Object.values(r.probability).reduce((x,y)=>x+y,0)-1)<1e-12);
 a.equal(f({...o,opponent:"BUF"}),null);
 a.equal(f({...o,period:"1H"}),null);
 a.equal(makeRoleShadow(ROOT,"2026-11-28T20:00:00Z",e)(o),null);
 a.equal(makeRoleShadow(ROOT,at,[])(o),null);
});
test("grade prior-only shadow against incumbent and historical rate without training or promotion",()=>{
 const positionShadow={revision:"nfl_verified_position_workload_shadow_v1",knownThrough:at,probability:{higher:.65,lower:.35}};
 const r={...o,asOf:at,outcome:"higher",officialFinalAt:"2026-11-29T22:00:00Z",
  probability:{higher:.52,lower:.48},baseline:{higher:.50,lower:.50},positionShadow};
 const x=evaluate([r],null);
 a.equal(x.positionShadow.againstIncumbent.decisionCount,1);
 a.equal(x.positionShadow.approved,false);
 a.equal(evaluate([{...r,positionShadow:{...positionShadow,knownThrough:r.officialFinalAt}}],null).positionShadow,null);
});
