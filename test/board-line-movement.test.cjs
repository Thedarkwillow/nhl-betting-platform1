"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {withMovement,validMovement}=require("../src/board-line-movement.cjs");
const row=(line,at,o={})=>({sport:"NHL",platform:"PrizePicks",player:"A B",market:"sog",tier:"standard",side:"Higher",gameStartAt:"2026-12-09T00:00:00Z",line,observedAt:at,...o});
test("records first and previous lines when a standard line moves, and carries history forward",()=>{
 const t1=withMovement([row(2.5,"2026-12-08T14:06:00Z")],[]);a.equal(t1[0].lineMovement,undefined);
 const t2=withMovement([row(3.5,"2026-12-08T17:06:00Z")],t1);
 a.deepEqual(t2[0].lineMovement,{firstLine:2.5,firstSeenAt:"2026-12-08T14:06:00Z",previousLine:2.5,previousSeenAt:"2026-12-08T14:06:00Z"});
 const t3=withMovement([row(3.5,"2026-12-08T20:06:00Z")],t2);
 a.deepEqual(t3[0].lineMovement,t2[0].lineMovement,"unchanged line keeps the earlier move");
 const t4=withMovement([row(3,"2026-12-08T22:06:00Z")],t3);
 a.deepEqual(t4[0].lineMovement,{firstLine:2.5,firstSeenAt:"2026-12-08T14:06:00Z",previousLine:3.5,previousSeenAt:"2026-12-08T20:06:00Z"});
 for(const r of [t2[0],t3[0],t4[0]])a.ok(validMovement(r.lineMovement,r));
});
test("no movement for unchanged lines, other tiers, other games or older/equal clocks",()=>{
 const p=[row(2.5,"2026-12-08T14:06:00Z")];
 a.equal(withMovement([row(2.5,"2026-12-08T17:06:00Z")],p)[0].lineMovement,undefined);
 a.equal(withMovement([row(3.5,"2026-12-08T17:06:00Z",{tier:"demon"})],[row(2.5,"2026-12-08T14:06:00Z",{tier:"demon"})])[0].lineMovement,undefined);
 a.equal(withMovement([row(3.5,"2026-12-08T17:06:00Z",{gameStartAt:"2026-12-10T00:00:00Z"})],p)[0].lineMovement,undefined);
 a.equal(withMovement([row(3.5,"2026-12-08T14:06:00Z")],p)[0].lineMovement,undefined);
 a.equal(validMovement({firstLine:2.5,firstSeenAt:"2026-12-08T14:06:00Z",previousLine:2.5,previousSeenAt:"2026-12-08T14:06:00Z"},row(2.5,"2026-12-08T17:00:00Z")),false);
});
test("the public contract accepts valid movement and rejects malformed movement",()=>{
 const c=require("../src/public-multisport-research-contract.cjs"),d=JSON.parse(JSON.stringify(require("./fixtures/multisport-board-model-research.sample.json")));
 const i=d.rows.findIndex(r=>r.tier==="standard");a.ok(i>=0);
 const r=d.rows[i],prior=new Date(Date.parse(r.observedAt)-3600000).toISOString();
 d.rows[i]={...r,lineMovement:{firstLine:r.line+1,firstSeenAt:prior,previousLine:r.line+1,previousSeenAt:prior}};
 a.doesNotThrow(()=>c.validate(d,Date.parse(d.generatedAt)+1000));
 d.rows[i].lineMovement.extra=1;a.throws(()=>c.validate(d,Date.parse(d.generatedAt)+1000));
});
test("contract accepts team/opponent codes and rejects bad or identical ones",()=>{
 const c=require("../src/public-multisport-research-contract.cjs"),d=JSON.parse(JSON.stringify(require("./fixtures/multisport-board-model-research.sample.json")));
 const at=Date.parse(d.generatedAt)+1000;d.rows[0]={...d.rows[0],team:"BOS",opponent:"TOR"};a.doesNotThrow(()=>c.validate(d,at));
 d.rows[0].opponent="BOS";a.throws(()=>c.validate(d,at));d.rows[0].opponent="<b>";a.throws(()=>c.validate(d,at));
 delete d.rows[0].opponent;a.throws(()=>c.validate(d,at));
});
