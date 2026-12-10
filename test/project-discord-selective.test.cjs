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
test("delivered qualified suggestions that lose eligibility before the game produce one withdrawal alert",()=>{
 const {transitions}=require("../scripts/send-project-discord-alerts.cjs");
 const now=Date.parse("2026-12-10T18:00:00Z"),q={base:'["prizepicks","nba","e","p","m","full","standard"]',line:20.5,side:"Higher",startAt:"2026-12-11T00:00:00Z",book:"prizepicks",label:"A Player · Points"};
 const rows={["a".repeat(64)]:{at:now-3600000,state:"confirmed",proof:"b".repeat(64),q},["c".repeat(64)]:{at:now,state:"confirmed",proof:"d".repeat(64),q:{...q,startAt:"2026-12-10T17:00:00Z"}},["e".repeat(64)]:{at:now,state:"reserved"}};
 const ev=transitions(rows,[],now);a.equal(ev.length,1);a.equal(ev[0].kind,"qualification_lost");a.match(ev[0].text,/No longer qualified: A Player · Points Higher 20.5/);
 a.equal(transitions(rows,[],now)[0].id,ev[0].id,"stable id: deduplicated by the ledger");
 a.equal(transitions({},[],now).length,0);
});
test("Underdog sender forwards line changes and other offer-state events (digested unless qualified)",()=>{
 const src=require("node:fs").readFileSync("scripts/send-underdog-restricted-alerts.cjs","utf8");
 for(const k of ["new_prop","alternate_tier","line_change","removed_prop","reposted_prop"])a.ok(src.includes('"'+k+'"'));
});
