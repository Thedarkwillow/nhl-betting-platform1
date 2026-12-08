"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {restrictedUnderdogRows,serializePublicReport}=require("../scripts/multisport-board-model-intake.cjs");
const {events}=require("../scripts/send-underdog-restricted-alerts.cjs");

test("restricted Underdog rows carry names only for Underdog and never serialize into the public report",()=>{
 const x={platform:"Underdog",sport:"NBA",r:{observedAt:"2026-12-08T14:05:00Z"}};
 const rows=[{offerId:"o1",market:"points",line:24.5,tier:"standard",startAt:"2026-12-09T00:00:00Z"}],source=[{offerId:"o1",identity:{player:"Jalen Brunson"}}];
 const r=restrictedUnderdogRows(x,rows,source);assert.equal(r.length,1);assert.equal(r[0].restricted,true);
 assert.equal(restrictedUnderdogRows({...x,platform:"PrizePicks"},rows,source).length,0);
 const report={kind:"public_multisport_board_model_research_v1",rows:[]};Object.defineProperty(report,"restrictedUnderdogRows",{value:r,enumerable:false});
 assert.doesNotMatch(serializePublicReport(report),/Brunson/);
});
test("sender reads only from outside the repository and routes to Underdog props",()=>{
 const now=Date.parse("2026-12-08T15:00:00Z"),rows=[{platform:"Underdog",sport:"NBA",player:"Jalen Brunson",market:"points",line:24.5,tier:"standard",observedAt:"2026-12-08T14:05:00Z",gameStartAt:"2026-12-09T00:00:00Z",restricted:true}];
 const f=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"ud-")),"rows.json");fs.writeFileSync(f,JSON.stringify({generatedAt:"2026-12-08T14:30:00Z",rows}));
 const e=events(f,now);assert.equal(e.length,1);assert.deepEqual(e[0].books,["underdog"]);assert.equal(e[0].kind,"new_prop");assert.match(e[0].text,/Underdog 24.5/);
 const inside=path.join(process.cwd(),"tmp-ud.json");fs.writeFileSync(inside,"{}");try{assert.throws(()=>events(inside,now),/outside the repository/);}finally{fs.unlinkSync(inside);}
});
