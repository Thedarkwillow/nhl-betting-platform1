"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {selective}=require("../scripts/send-project-discord-alerts.cjs");
test("selective mode: unqualified prop events become one labelled research digest per platform and 3-hour block",()=>{
 const ev=(kind,book,i)=>({id:"e"+i,kind,books:[book],sport:"nba",tier:"standard",text:"x"});
 const events=[ev("new_prop","prizepicks",1),ev("new_prop","prizepicks",2),ev("line_change","prizepicks",3),ev("alternate_tier","underdog",4),{id:"r",kind:"research_update",text:"y"}];
 const env={PROJECT_DISCORD_SELECTIVE:"1"},now=Date.parse("2026-12-10T14:05:00Z");
 const out=selective(events,{now,env});
 a.equal(out.filter(e=>e.kind==="new_prop"||e.kind==="line_change").length,0);
 const d=out.filter(e=>e.kind==="research_digest");a.equal(d.length,2);
 a.match(d.find(x=>x.books[0]==="prizepicks").text,/not a recommendation.*2 new · 1 line changes/);
 a.equal(out.filter(e=>e.kind==="research_update").length,1);
 const again=selective(events,{now:now+60*60000,env}),later=selective(events,{now:now+4*3600000,env});
 a.equal(again.find(x=>x.kind==="research_digest").id,d[0].id,"same block -> same id (deduplicated)");
 a.notEqual(later.find(x=>x.kind==="research_digest").id,d[0].id);
 a.equal(selective(events,{now,env:{}}).length,events.length,"off unless enabled");
});
test("research digest renders with its own label",()=>{
 const {message}=require("../scripts/project-discord-line-alerts.cjs");
 if(typeof message!=="function")return;
 const m=message([{id:"d",kind:"research_digest",books:["prizepicks"],text:"Research update — not a recommendation.",observedAt:"2026-12-10T14:00:00Z"}]);
 a.match(m.content,/Research update \(not a recommendation\)/);
});
test("research digest is in a delivered priority band",async()=>{
 const src=require("node:fs").readFileSync("scripts/send-project-discord-alerts.cjs","utf8");
 const bands=/for\(const rank of \[([0-9,]+)\]\)/.exec(src)[1].split(",").map(Number);
 const m=/const priority=e=>e.kind==='research_digest'\?(\d)/.exec(src);a.ok(m&&bands.includes(Number(m[1])));
});
