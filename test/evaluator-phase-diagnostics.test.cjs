"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {phaseTracker,memoizeMappedRows}=require("../scripts/evaluator-phase-diagnostics.cjs");
test("phase logs have start and completion, counts only and monotone elapsed",()=>{
 const rows=[],m={heapUsed:7*1048576,rss:12*1048576,external:2*1048576};let now=10;
 const done=phaseTracker("v5",{emit:x=>rows.push(x),clock:()=>now,memory:()=>m})("historical_finals");
 now=321;done({finals:24,invalid:-1,name:"restricted",fraction:1.5,more:{a:1}});
 a.deepEqual(rows,[{kind:"evaluator_phase",evaluator:"v5",stage:"historical_finals",phase:"start",elapsedMs:0,heapMiB:7,rssMiB:12,externalMiB:2,counts:{}},{kind:"evaluator_phase",evaluator:"v5",stage:"historical_finals",phase:"complete",elapsedMs:311,heapMiB:7,rssMiB:12,externalMiB:2,counts:{finals:24}}]);
});
test("memo is keyed by exact start clock even for the same report, preserving mapped outcomes",()=>{
 let calls=0;const f=(st,rep)=>{calls++;return rep.rows.filter(x=>x.known<st).map(x=>({id:x.id,status:x.status}));};
 const early="2026-12-21T01:00:00Z",late="2026-12-21T03:00:00Z",rep={rows:[{id:"a",status:"out",known:"2026-12-21T00:00:00Z"},{id:"b",status:"out",known:"2026-12-21T02:00:00Z"}]};
 const baseline=[f(early,rep),f(late,rep),f(early,rep)];calls=0;const memo=memoizeMappedRows(f);
 a.deepEqual([memo(early,rep),memo(late,rep),memo(early,rep)],baseline);a.equal(calls,2);
 a.equal(memo(early,rep).length,1);a.equal(memo(late,rep).length,2);a.equal(calls,2);
});
