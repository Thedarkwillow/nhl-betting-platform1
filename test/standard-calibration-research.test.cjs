"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const S=require("../src/standard-calibration-research.cjs");
test("decomposition identity, chronological fitting, overconfidence repaired, identifier-free output",()=>{
 let s=1;const r=()=>{s=(s*69069+1)>>>0;return s/4294967296;};const g=[];
 for(let d=1;d<=6;d++)for(let i=0;i<200;i++){const truth=0.3+0.4*r(),stated=0.5+2*(truth-0.5)+(r()-0.5)*0.1;// overconfident
  g.push({platform:"PrizePicks",sport:i%2?"NHL":"NBA",market:"m"+(i%3),period:"full_game",eventId:"e"+d+i,playerId:"p"+i,line:1.5,tier:"standard",asOf:"2026-12-0"+d+"T14:00:00Z",
   probability:{higher:Math.min(0.97,Math.max(0.03,stated)),lower:1-Math.min(0.97,Math.max(0.03,stated))},outcome:r()<truth?"higher":"lower"});}
 const rows=S.rowsOf(g);a.equal(rows.length,1200);
 const d=S.decompose(rows.map(x=>({...x,q:x.p})));a.ok(Math.abs(d.reliability-d.resolution+d.uncertainty-d.brier)<0.01);
 const c=S.compare(rows);a.ok(c.testSlates.length>=4);a.ok(c.methods.platt.brier<c.methods.raw.brier);a.ok(c.methods.shrinkage.brier<c.methods.raw.brier);
 for(const m of Object.values(c.methods))a.equal(m.n,c.methods.raw.n);
 const rep=S.report(g,{generatedAt:"2026-12-09T00:00:00Z"});a.ok(S.validatePublic(rep));a.ok(rep.breakdown["NHL|m0|higher"]||rep.breakdown["NHL|m0|lower"]);
 // Goblin/demon rows are excluded from the Standard study.
 a.equal(S.rowsOf([{...g[0],tier:"goblin"}]).length,0);
});
