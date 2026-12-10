"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs");
const P=require("../assets/model-revisions-panel.js");
test("renders gates, reserve and development splits from published reports; escapes text",()=>{
 const v2=JSON.parse(fs.readFileSync("data/challenger-v2-evaluation.json","utf8"));
 const m=P.viewModel(v2,null,{modelApproved:false,results:{COD:{models:{model:{n:10,mae:7},recentAverage:{mae:8},leagueAverage:{mae:7.5}}}}});
 a.equal(m.available,true);a.equal(m.revisions[0].progress.gate.slates,10);a.ok(m.revisions[0].development.length>=1);
 const h=P.html(m);a.match(h,/Untouched slates/);a.match(h,/Development evidence/);a.match(h,/not offered-line/);
 a.equal(P.viewModel({modelApproved:true},null,null).available,false);
 a.doesNotMatch(P.html(P.viewModel({...v2,reserve:{...v2.reserve,status:"<b>x</b>"}},null,null)),/<b>x<\/b>/);
});
test("index loads the panel",()=>{const s=fs.readFileSync("index.html","utf8");a.match(s,/id="modelRevisions"/);a.match(s,/model-revisions-panel\.js/);});
