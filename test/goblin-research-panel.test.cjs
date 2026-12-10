"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const P=require("../assets/goblin-research-panel.js");
test("Goblin panel labels research and separates estimate from confidence; unique id",()=>{
 const d={kind:"public_tier_challenger_research_v1",modelApproved:false,tiers:{goblin:{rows:184,slates:6,alwaysHigher:{rate:0.652,ci95:[0.58,0.72]},development:{models:{v4:{n:80,hitRate:0.6,brier:0.22,higherRate:0.65,higherCi95:[0.54,0.74]}},bySport:{NHL:{rows:80,alwaysHigherRate:0.65,ci95:[0.54,0.74]}}},prospective:{v4:{opensFrom:"2026-12-10",slates:0,rows:0}}}}};
 const h=P.html(d);a.match(h,/no tier or model is qualified/);a.match(h,/0 \/ 10/);a.match(h,/65\.2%/);a.match(P.html(null),/not available/);
 const html=require("node:fs").readFileSync("index.html","utf8");a.equal((html.match(/id="goblinResearch"/g)||[]).length,1);a.equal((html.match(/id="modelRevisions"/g)||[]).length,1);
});
