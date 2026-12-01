"use strict";
const test=require("node:test"),a=require("node:assert/strict");
const {candidate,evaluate}=require("../src/esports-parity-context.cjs");
const h="a".repeat(64),b="b".repeat(64),at="2026-11-30T17:30:00Z";
const base={higher:.5,lower:.5,push:0},adjusted={higher:.8,lower:.2,push:0};
const p={priorSeries:15,baseline:base,contextChallengers:{opponent:{n:12,probabilities:adjusted},mapPool:{n:12,probabilities:adjusted},rolePatch:{n:12,probabilities:adjusted}},exposureChallenger:{n:15,probabilities:adjusted}};
test("all five esports use independent context probabilities rather than only listing context",()=>{
 for(const title of ["CS2","VALORANT","DOTA2","LOL","COD"]){
  const o={title,platform:"Underdog",market:"kills",maps:[1,2],ruleset:"r",ruleVersion:"v",seriesId:"s",capturedAt:at,context:{independentEvidenceVerified:true,sourceDocumentSha256:b,sourceUrl:"https://example.test/match",knownAt:at}};
  const x=candidate(o,p,h);a.equal(x.components.length,5);a.ok(x.probability.higher>.7);
  const y=candidate({...o,context:{...o.context,sourceDocumentSha256:h}},p,h);
  a.equal(y.components.length,2);a.equal(y.independentContextDigest,null);
  const f={generatedAt:at,rows:[{key:"k",offer:o,forecast:p,frozenDirection:"Higher",parityContextShadow:x}]};
  const g=evaluate(f,[{key:"k",outcome:"correct"}]);a.equal(g[0].rows,1);a.ok(g[0].candidate.brier<g[0].baseline.brier);
  a.equal(g[0].approved,false);a.equal(evaluate(f,[{key:"k",outcome:"pending"}]).length,0);
 }
});
test("no fabricated context if evidence is missing or future",()=>{
 const o={capturedAt:at,context:{independentEvidenceVerified:true,sourceDocumentSha256:b,sourceUrl:"https://example.test",knownAt:"2026-12-01T00:00:00Z"}};
 a.equal(candidate(o,{...p,contextChallengers:{}},h),null);
});
