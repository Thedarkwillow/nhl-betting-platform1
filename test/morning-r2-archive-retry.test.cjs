"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {makeArchive}=require("../src/morning-r2-archive.cjs");
const cfg={account:"a".repeat(32),bucket:"bucket-1",access:"A".repeat(20),secret:"s".repeat(20)};
test("transient transport errors and 5xx are retried; 412 after an unseen success is idempotent",async()=>{
 let n=0;const client=async(u,o)=>{n++;if(n===1)throw Error("reset");if(n===2)return {status:503,ok:false,headers:new Map()};return {status:200,ok:true,headers:new Map([["content-length","2"]]),arrayBuffer:async()=>Buffer.from("{}")};};
 const ar=makeArchive(cfg,{client});const b=await ar.read("morning/x.json");a.equal(b.toString(),"{}");a.equal(n,3);
 let m=0;const put=makeArchive(cfg,{client:async()=>{m++;if(m===1)throw Error("reset");return {status:412,ok:false};}});
 a.equal(await put.putIfAbsent("morning/y.json",Buffer.from("x")),false);a.equal(m,2);
 const dead=makeArchive(cfg,{client:async()=>{throw Error("down");}});await a.rejects(dead.read("morning/z.json"),/r2_transport_failed/);
});
