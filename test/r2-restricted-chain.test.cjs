"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {push,pull,head}=require("../scripts/r2-restricted-chain.cjs");
function fake(){const m=new Map();return {m,async read(k,o){if(!m.has(k)){if(o?.missingOk)return null;throw Error("missing");}return m.get(k);},async putIfAbsent(k,b){if(m.has(k))return false;m.set(k,Buffer.from(b));return true;}};}
const P="morning/restricted-chain/test-source";
test("push appends immutable numbered entries and pull replays them in order",async()=>{
 const f=fake();
 const r1=await push(f,P,[{name:"1-1-a.json",bytes:Buffer.from("A")}]);const r2=await push(f,P,[{name:"2-1-b.json",bytes:Buffer.from("B")}]);
 a.equal(r1.entry,0);a.equal(r2.entry,1);a.equal(await head(f,P),2);
 const got=await pull(f,P);a.deepEqual(got.map(x=>[x.name,x.bytes.toString(),x.entry]),[["1-1-a.json","A",0],["2-1-b.json","B",1]]);
});
test("identical bytes are stored once and tampered objects are rejected",async()=>{
 const f=fake();await push(f,P,[{name:"x.json",bytes:Buffer.from("same")}]);await push(f,P,[{name:"y.json",bytes:Buffer.from("same")}]);
 a.equal([...f.m.keys()].filter(k=>k.includes("/objects/")).length,1);
 const k=[...f.m.keys()].find(x=>x.includes("/objects/"));f.m.set(k,Buffer.from("tampered"));
 await a.rejects(pull(f,P));
});
test("invalid prefixes and file names are rejected",async()=>{
 await a.rejects(push(fake(),"../evil",[]));
 await a.rejects(push(fake(),P,[{name:"../x",bytes:Buffer.from("x")}]));
});
test("v2 entries carry writer clocks, a previous-entry link and an independent readback receipt; provenance never moves later",async()=>{
 const f=fake();let t=Date.parse("2026-12-06T20:00:00Z");const clock=()=>new Date(t+=1000).toISOString();
 const r1=await push(f,P,[{name:"a.json",bytes:Buffer.from("A")}],{clock});
 await push(f,P,[{name:"b.json",bytes:Buffer.from("B")},{name:"a.json",bytes:Buffer.from("A")}],{clock});
 a.ok(Date.parse(r1.readbackAt)>=Date.parse(r1.recordedAt));
 const got=await pull(f,P);
 const first=got.find(x=>x.name==="a.json");a.equal(first.entry,0);a.equal(first.recordedAt,r1.recordedAt);a.equal(first.receiptAt,r1.readbackAt);
 // Tampering with an earlier entry breaks the link of the next one.
 const k=P+"/chain/000000.json",orig=f.m.get(k);f.m.set(k,Buffer.from(orig.toString().replace("A","X").replace(/"recordedAt":"[^"]+"/,'"recordedAt":"2026-01-01T00:00:00.000Z"')));
 await a.rejects(pull(f,P),/chain_link|chain_receipt|chain_clock_order/);
});
