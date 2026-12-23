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
test("a body that drops mid-stream is re-read; persistent body failures are transport failures",async()=>{
 let n=0;const ok=(status,body,h)=>({status,ok:status<300,headers:new Map(h),arrayBuffer:async()=>body});
 const drop=()=>({status:206,ok:true,headers:new Map([["content-range","bytes 0-1/4"]]),arrayBuffer:async()=>{throw new TypeError("terminated");}});
 const ar=makeArchive(cfg,{client:async()=>{n++;return n===1?drop():ok(206,Buffer.from("ab"),[["content-range","bytes 0-1/4"]]);}});
 a.deepEqual(await ar.readRange("morning/x.json",0,1),{bytes:Buffer.from("ab"),total:4});a.equal(n,2);
 let m=0;const full=makeArchive(cfg,{client:async()=>{m++;return m===1?{...drop(),status:200}:ok(200,Buffer.from("{}"),[["content-length","2"]]);}});
 a.equal((await full.read("morning/y.json")).toString(),"{}");a.equal(m,2);
 let d=0;const dead=makeArchive(cfg,{client:async()=>{d++;return drop();}});
 await a.rejects(dead.readRange("morning/z.json",0,1),/r2_transport_failed/);a.equal(d,3);
 a.equal(await makeArchive(cfg,{client:async()=>ok(404,null,[])}).read("morning/q.json",{missingOk:true}),null);
 await a.rejects(makeArchive(cfg,{client:async()=>ok(403,null,[])}).read("morning/q.json"),/r2_read_denied/);
});
test("large uploads get more time; reads and small writes keep 25 seconds",async t=>{
 const real=AbortSignal.timeout,limits=[];AbortSignal.timeout=ms=>{limits.push(ms);return real.call(AbortSignal,ms);};t.after(()=>{AbortSignal.timeout=real;});
 const ar=makeArchive(cfg,{client:async()=>({status:200,ok:true,headers:new Map([["content-length","2"]]),arrayBuffer:async()=>Buffer.from("{}")})});
 await ar.putIfAbsent("morning/s.json",Buffer.from("{}"));await ar.read("morning/s.json");await ar.putIfAbsent("morning/b.json",Buffer.alloc(40_000_000));
 a.deepEqual(limits,[25000,25000,35000]);
});
test("large downloads get time for their size: ranges at once, whole objects after a lost body",async t=>{
 const real=AbortSignal.timeout,limits=[];AbortSignal.timeout=ms=>{limits.push(ms);return real.call(AbortSignal,ms);};t.after(()=>{AbortSignal.timeout=real;});
 const lost=(status,h)=>({status,ok:true,headers:new Map(h),arrayBuffer:async()=>{throw new DOMException("timeout","TimeoutError");}});
 const range=makeArchive(cfg,{client:async()=>lost(206,[["content-range","bytes 0-31999999/570000000"]])});
 await a.rejects(range.readRange("morning/s.json",0,31_999_999),/r2_transport_failed/);
 a.deepEqual(limits.splice(0),[57000,57000,57000]);
 const whole=makeArchive(cfg,{client:async()=>lost(200,[["content-length","200000000"]])});
 await a.rejects(whole.read("morning/s.json"),/r2_transport_failed/);
 a.deepEqual(limits.splice(0),[25000,225000,225000]);
});
