"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {modelBoard,message}=require("../scripts/project-discord-line-alerts.cjs");
const now=Date.parse("2026-12-07T23:40:00Z");
const row=o=>({sport:"NFL",platform:"PrizePicks",player:"Zach Charbonnet",market:"rushing_attempts",line:19,tier:"standard",side:"Lower",
 observedAt:"2026-12-07T23:20:00Z",gameStartAt:"2026-12-08T01:15:00Z",historyProfile:{windows:[{limit:10,n:10,higher:1,lower:9,tie:0,mean:13}]},...o});
const doc=rows=>({kind:"public_multisport_board_model_research_v1",researchOnly:true,modelApproved:false,generatedAt:"2026-12-07T23:24:31Z",rows});

test("own model board rows become per-platform prop events with history, never a side",()=>{
 const e=modelBoard(doc([row(),row({platform:"Underdog",tier:"demon",line:24.5})]),now);
 assert.equal(e.length,2);
 assert.deepEqual(e.map(x=>[x.kind,x.books[0]]),[["new_prop","prizepicks"],["alternate_tier","underdog"]]);
 assert.match(e[0].text,/NFL · Zach Charbonnet · rushing attempts · standard — PrizePicks 19 · last 10: 1 over \/ 9 under, mean 13/);
 assert.doesNotMatch(e[0].text,/Lower|Higher/);
 assert.match(message(e).content,/research, not a recommendation/);
 // Same line, later observation: same id, so the ledger suppresses a re-post; a line move is a new event.
 assert.equal(modelBoard(doc([row({observedAt:"2026-12-07T23:30:00Z"})]),now)[0].id,e[0].id);
 assert.notEqual(modelBoard(doc([row({line:18.5})]),now)[0].id,e[0].id);
});

test("started games, stale rows, stale or approved documents and unknown platforms are excluded",()=>{
 assert.equal(modelBoard(doc([row({gameStartAt:"2026-12-07T23:00:00Z"})]),now).length,0);
 assert.equal(modelBoard(doc([row({observedAt:"2026-12-07T17:00:00Z"})]),now).length,1); // same capture day
 assert.equal(modelBoard(doc([row({observedAt:"2026-12-07T05:00:00Z"})]),now).length,0);
 assert.equal(modelBoard(doc([row({platform:"Other"})]),now).length,0);
 assert.equal(modelBoard({...doc([row()]),generatedAt:"2026-12-07T19:00:00Z"},now).length,1); // same capture day
 assert.equal(modelBoard({...doc([row()]),generatedAt:"2026-12-07T04:00:00Z"},now).length,0);
 assert.equal(modelBoard({...doc([row()]),modelApproved:true},now).length,0);
 assert.equal(modelBoard(null,now).length,0);
});
