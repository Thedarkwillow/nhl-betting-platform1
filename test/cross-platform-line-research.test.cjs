"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const X=require("../src/cross-platform-line-research.cjs");
const g=(platform,line,outcome,i,extra={})=>({platform,sport:"NBA",eventId:"e"+i,playerId:"p"+i,market:"points",period:"full_game",tier:"standard",line,outcome,asOf:"2026-12-08T14:00:00Z",...extra});
test("pairs platforms, scores the easier side, excludes non-standard and identifiers",()=>{
 const rows=[];for(let i=0;i<10;i++){rows.push(g("PrizePicks",20.5,i<7?"higher":"lower",i),g("Underdog",21.5,i<7?"higher":"lower",i));}
 rows.push(g("PrizePicks",10.5,"higher",99),g("Underdog",10.5,"lower",99),g("Underdog",5.5,"higher",50,{tier:"goblin"}),g("PrizePicks",5.5,"higher",50));
 const s=X.study(rows);a.equal(s.pairs,11);const c=s.cells.all;a.equal(c.differentLine,10);a.equal(c.sameLine,1);
 a.equal(c.higherAtLowerLine.hitRate,0.7);a.equal(c.lowerAtHigherLine.hitRate,0.3);a.equal(c.easierSide.n,20);
 a.ok(X.validatePublic(X.report(rows,{generatedAt:"2026-12-09T00:00:00Z"})));
});
