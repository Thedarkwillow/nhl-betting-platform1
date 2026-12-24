"use strict";
// Daily settlement documents repeat every earlier grade. readGrades drops exact copies and must leave every consumer's
// selected rows, order and probabilities unchanged.
const test=require("node:test"),a=require("node:assert/strict");
const {readGrades,finalsAsOfEachFreeze}=require("../scripts/evaluate-model-challengers.cjs");
const {buildRows}=require("../src/challenger-v2-evaluation.cjs"),{marketIndex}=require("../src/challenger-v5-evaluation.cjs");
const {buildTierRows,TIERS}=require("../src/tier-challenger-evaluation.cjs");
const T=Date.parse("2026-12-19T20:00:00Z"),base="morning/paper-cal-v1/assessments/";
const archive=docs=>{const m=new Map(Object.entries(docs).map(([k,grades])=>[base+k+".json",Buffer.from(JSON.stringify({kind:"restricted_morning_paper_settlement_v1",grades})+"\n")]));
 return {async read(k,{missingOk=false}={}){if(m.has(k))return m.get(k);if(missingOk)return null;throw Error("r2_read_denied");}};};
const row=(id,o={})=>({platform:"PrizePicks",sport:"NBA",market:"points",period:"game",eventId:"e"+id%7,playerId:"p"+id,team:"A",opponent:"B",line:10.5+id%5,tier:"standard",slot:"06",
 asOf:"2026-12-1"+id%8+"T14:00:00.000Z",startAt:"2026-12-1"+(id%8+1)+"T01:00:00.000Z",outcome:id%2?"higher":"lower",probability:{higher:0.4+id%10/50,lower:0.6-id%10/50},...o});
function fixture(){
 const tiers=[{},{tier:"goblin"},{tier:"demon"},{platform:"Underdog",tier:"native_variant",nativeOffer:{selections:[{side:"higher",payoutMultiplier:0.9},{side:"lower",payoutMultiplier:1.1}]}}];
 const d1=Array.from({length:120},(_,i)=>row(i,tiers[i%4]));
 d1[0]={...d1[0],outcome:"pending"};
 const settled=[row(0),...d1.slice(1)];
 // Same offer again: a later freeze, a tie on the freeze clock with another probability, and an earlier freeze found later.
 const later=row(4,{asOf:"2026-12-14T17:00:00.000Z"}),tie=row(8,{probability:{higher:0.7,lower:0.3}}),earlier=row(12,{asOf:"2026-12-14T13:00:00.000Z"});
 const d2=[...settled,later,tie,earlier];
 return {"2026-12-17":d1,"2026-12-18":d2,"2026-12-18-recovery":d2,"2026-12-19":[...d2,row(500)]};
}
test("exact copies are dropped, changed rows stay, order is first appearance",async()=>{
 const arch=archive(fixture()),all=await readGrades(arch,T,5,{dropCopies:false,everyDocument:true}),out=await readGrades(arch,T,5,{everyDocument:true});
 a.equal(all.copies,0);a.equal(out.docs,all.docs);a.equal(out.grades.length+out.copies,all.grades.length);a.ok(out.copies>300);
 const uniq=[...new Set(all.grades.map(g=>JSON.stringify(g)))];
 a.deepEqual(out.grades.map(g=>JSON.stringify(g)),uniq);
 const zero=out.grades.filter(g=>g.playerId==="p0");
 a.deepEqual(zero.map(g=>g.outcome).sort(),["lower","pending"]);
});
test("every consumer selects the same rows in the same order with and without copies",async()=>{
 const arch=archive(fixture()),all=(await readGrades(arch,T,5,{dropCopies:false,everyDocument:true})).grades,out=(await readGrades(arch,T,5)).grades;
 const std=buildRows(out,[]).rows;a.ok(std.length>20);a.deepEqual(std,buildRows(all,[]).rows);
 for(const t of Object.keys(TIERS)){const x=buildTierRows(out,[],t);a.ok(x.rows.length>20);a.deepEqual({rows:x.rows,funnel:x.funnel},(({rows,funnel})=>({rows,funnel}))(buildTierRows(all,[],t)));}
 const m=marketIndex(out);a.ok(m.size>20);a.deepEqual([...m],[...marketIndex(all)]);
 const clocks=g=>{const seen=[];finalsAsOfEachFreeze("",g,"2026-12-19T20:00:00.000Z",(_,c)=>{seen.push(c);return [];});return seen;};
 a.deepEqual(clocks(out),clocks(all));
});
test("reading stops at the newest daily document, which already holds every earlier forecast",async()=>{
 const f=fixture();f["2026-12-19-intraday-0900"]=[row(501)];const read=[],arch=archive(f),spy={async read(k,o){read.push(k.slice(base.length,-5));return arch.read(k,o);}};
 const all=await readGrades(arch,T,5,{everyDocument:true}),out=await readGrades(spy,T,5);
 a.equal(all.docs,5);a.equal(out.docs,4);a.ok(!read.some(k=>k.startsWith("2026-12-17")));
 a.deepEqual(out.grades,all.grades.slice(0,out.grades.length));
 a.deepEqual([...new Set(all.grades.slice(out.grades.length).map(g=>g.outcome))],["pending"]);
 // Today's and yesterday's documents are both read even when today's daily grade exists; with neither, it looks further back.
 delete f["2026-12-19"];delete f["2026-12-18"];delete f["2026-12-18-recovery"];
 const older=await readGrades(archive(f),T,5);a.equal(older.docs,2);a.equal(older.grades.length,121);
});
