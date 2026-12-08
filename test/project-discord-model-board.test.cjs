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

test("a published standard-line move is a line change with a distinct id, never a side",()=>{
 const mv={firstLine:18.5,firstSeenAt:"2026-12-07T14:06:00Z",previousLine:18.5,previousSeenAt:"2026-12-07T14:06:00Z"};
 const e=modelBoard(doc([row({lineMovement:mv})]),now);
 assert.equal(e.length,1);assert.equal(e[0].kind,"line_change");assert.match(e[0].text,/18.5 → 19/);assert.doesNotMatch(e[0].text,/Lower|Higher/);
 assert.notEqual(e[0].id,modelBoard(doc([row()]),now)[0].id);
 // Same move seen again later: same id, so the ledger suppresses the repeat.
 assert.equal(modelBoard(doc([row({lineMovement:mv,observedAt:"2026-12-07T23:30:00Z"})]),now)[0].id,e[0].id);
 // A stale move (older than the capture day) falls back to an ordinary prop event.
 assert.equal(modelBoard(doc([row({lineMovement:{...mv,previousSeenAt:"2026-12-06T23:00:00Z",firstSeenAt:"2026-12-06T23:00:00Z"}})]),now)[0].kind,"new_prop");
});
test("props missing from the latest board are removals only for scopes on both boards and before game start",()=>{
 const prev={...doc([row(),row({player:"Kenneth Walker",line:12.5,tier:"goblin"}),row({sport:"NHL",player:"A B",market:"shots",line:2.5})]),generatedAt:"2026-12-07T20:00:00Z"};
 const cur=doc([row()]);
 const e=modelBoard(cur,now,prev).filter(x=>x.kind==="removed_prop");
 assert.deepEqual(e.map(x=>x.text.split(" · ")[1]),["Kenneth Walker"]);// NHL scope absent now: not a removal
 assert.match(e[0].text,/not on the latest board/);
 // Moved standard lines are not removals.
 const moved=modelBoard(doc([row({line:20})]),now,{...doc([row()]),generatedAt:"2026-12-07T20:00:00Z"}).filter(x=>x.kind==="removed_prop");
 assert.equal(moved.length,0);
 // Started games and stale previous boards produce nothing.
 assert.equal(modelBoard(cur,now,{...prev,rows:[row({player:"Q",gameStartAt:"2026-12-07T23:00:00Z"})]}).filter(x=>x.kind==="removed_prop").length,0);
 assert.equal(modelBoard(cur,now,{...prev,generatedAt:"2026-12-07T01:00:00Z"}).filter(x=>x.kind==="removed_prop").length,0);
});
