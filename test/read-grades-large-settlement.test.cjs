"use strict";
// Regression: readGrades must not spread a settlement's grades array into push() (RangeError: Maximum call stack
// size exceeded once a daily document holds a few hundred thousand rows; runs 51139142007, 51160298025, 51161776924).
const test=require("node:test"),a=require("node:assert/strict");
const {readGrades}=require("../scripts/evaluate-model-challengers.cjs");
test("readGrades keeps every row, in order, from a settlement too large for a spread argument",async()=>{
 const n=400000,grades=Array.from({length:n},(_,k)=>({k}));
 const key="morning/paper-cal-v1/assessments/2026-12-19.json",store=new Map([[key,Buffer.from(JSON.stringify({kind:"restricted_morning_paper_settlement_v1",grades})+"\n")]]);
 const arch={async read(k,{missingOk=false}={}){if(store.has(k))return store.get(k);if(missingOk)return null;throw Error("r2_read_denied");},async readRange(k){return store.get(k)??null;}};
 const out=await readGrades(arch,Date.parse("2026-12-19T20:00:00Z"),0);
 a.equal(out.docs,1);a.equal(out.grades.length,n);a.equal(out.grades[0].k,0);a.equal(out.grades[n-1].k,n-1);
});
