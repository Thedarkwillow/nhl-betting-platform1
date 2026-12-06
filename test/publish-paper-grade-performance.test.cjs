"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {run}=require("../scripts/publish-paper-grade-performance.cjs");
const row=(o={})=>({platform:"Underdog",sport:"NBA",market:"points",period:"full_game",eventId:"e",playerId:"p",offerId:"secret",line:20.5,tier:"standard",model:"m",slot:"09",
 sides:["Higher","Lower"],asOf:"2026-12-06T17:08:00Z",probability:{higher:0.7,lower:0.3,tie:0},baseline:{higher:0.5,lower:0.5,tie:0},outcome:"pending",...o});
const store=docs=>({read:async k=>docs[k]?Buffer.from(JSON.stringify(docs[k])):null});
test("merges primary and recovery settlements, resolves pending, publishes no identifiers",async()=>{
 const doc=g=>({kind:"restricted_morning_paper_settlement_v1",grades:g});
 const s=await run(store({"morning/paper-cal-v1/assessments/2026-12-06.json":doc([row()]),
  "morning/paper-cal-v1/assessments/2026-12-07.json":doc([row({outcome:"higher",actual:25})])}),{now:()=>new Date("2026-12-07T20:00:00Z")});
 a.equal(s.overall.correct,1);a.equal(s.overall.pending,0);a.equal(s.sources.settlementDocuments,2);
 a.equal(/secret|"playerId"/.test(JSON.stringify(s)),false);
});
test("missing or invalid settlements stop safely",async()=>{
 await a.rejects(run(store({}),{now:()=>new Date("2026-12-07T20:00:00Z")}),/no_settlement_archive/);
 await a.rejects(run(store({"morning/paper-cal-v1/assessments/2026-12-07.json":{kind:"x"}}),{now:()=>new Date("2026-12-07T20:00:00Z")}),/invalid_settlement_archive/);
});
