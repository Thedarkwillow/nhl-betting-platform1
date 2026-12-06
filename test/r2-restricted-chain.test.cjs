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
