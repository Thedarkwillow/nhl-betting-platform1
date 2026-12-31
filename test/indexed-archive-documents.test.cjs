"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {readIndexed}=require("../src/indexed-archive-documents.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex");
function archive(n,{delay=()=>0,edit=()=>{}}={}){
 const m=new Map();
 for(let i=0;i<n;i++){const d=Buffer.from(JSON.stringify({i}));m.set("d/"+i,d);m.set("p/"+i+".json",Buffer.from(JSON.stringify({key:"d/"+i,digest:sha(d),readbackAt:"t"+i})));}
 edit(m);const s={reads:[],live:0,peak:0};
 return {s,async read(k,o){assert.equal(o.missingOk,true);s.reads.push(k);s.peak=Math.max(s.peak,++s.live);await new Promise(r=>setTimeout(r,delay(k)));s.live--;
  const v=m.get(k)??null;if(v instanceof Error)throw v;return v;}};
}
// The loop this replaces.
async function serial(a,prefix,limit=500){const out=[];for(let i=0;i<limit;i++){const b=await a.read(prefix+i+".json",{missingOk:true});if(!b)break;const x=JSON.parse(b),d=await a.read(x.key,{missingOk:true});if(d&&sha(d)===x.digest)out.push({x,doc:JSON.parse(d)});}return out;}
test("same documents in the same order as one at a time, whatever arrives first",async()=>{
 const edit=m=>{m.delete("d/3");m.set("d/5",Buffer.from("{}"));m.delete("p/21.json");}; // missing, altered, chain gap
 const want=await serial(archive(25,{edit}),"p/"),a=archive(25,{edit,delay:k=>(k.charCodeAt(2)*7)%11});
 assert.deepEqual(await readIndexed(a,"p/"),want);assert.equal(want.length,19);
 assert.ok(a.s.peak>1&&a.s.peak<=8);
});
test("empty chain, limit and one-at-a-time",async()=>{
 assert.deepEqual(await readIndexed(archive(0),"p/"),[]);
 const a=archive(9);assert.equal((await readIndexed(a,"p/",{limit:4})).length,4);assert.ok(!a.s.reads.includes("p/4.json"));
 const b=archive(9);assert.equal((await readIndexed(b,"p/",{parallel:1})).length,9);assert.equal(b.s.peak,1);
 await assert.rejects(readIndexed(a,"p/",{parallel:0}),/indexed_parallel_invalid/);
});
test("an error inside the chain is raised; one past its end is not",async()=>{
 const fail=k=>m=>m.set(k,Error("r2_transport_failed"));
 await assert.rejects(readIndexed(archive(6,{edit:fail("d/4"),delay:k=>k==="p/0.json"?5:0}),"p/"),/r2_transport_failed/);
 await assert.rejects(readIndexed(archive(6,{edit:m=>m.set("p/2.json",Buffer.from("{"))}),"p/"),SyntaxError);
 assert.equal((await readIndexed(archive(3,{edit:fail("p/6.json")}),"p/")).length,3);
});
