"use strict";
// Downloads settlement byte ranges in a worker thread, into a few reused shared buffers.
//
// Why: fetch delivers a large body as thousands of small buffers. V8 counts each one as external memory and keeps starting
// garbage collections because of it. Those are cheap in an empty process, but every one costs far more once a report or
// scoring job holds a gigabyte or more of rows, so the same 600 MB document took 18 s early in a job and over 30 s later.
// In the worker the buffers belong to a small heap of their own, and the shared slots are allocated once.
//
// Same requests, checks, retries and error codes as archive.readRange(). If the worker cannot run, `fallback` reads the
// range in this thread instead. The caller must call release() when it no longer needs `bytes`: the slot is then reused.
const path=require("node:path");
const SLOT_BYTES=32_000_000,SLOTS=5;
function rangeReader(config,fallback,{slotBytes=SLOT_BYTES,slots=SLOTS,file=path.join(__dirname,"settlement-range-worker.cjs")}={}){
 let worker=null,buffers=null,broken=false,nextId=0;
 const free=[],waiting=[],pending=new Map();
 const release=slot=>{const w=waiting.shift();if(w)w(slot);else free.push(slot);};
 const idle=()=>{if(!pending.size)worker?.unref();}; // An idle worker must not keep the process alive.
 const fail=()=>{
  broken=true;worker=null;
  for(const p of pending.values())p.resolve({failed:true});
  pending.clear();
 };
 function start(){
  if(worker||broken)return;
  try{
   const {Worker}=require("node:worker_threads");
   buffers=Array.from({length:slots},()=>new SharedArrayBuffer(slotBytes));
   for(let i=0;i<slots;i++)free.push(i);
   const own=worker=new Worker(file,{workerData:{config,slots:buffers}});
   own.on("message",m=>{const p=pending.get(m.id);pending.delete(m.id);idle();p?.resolve(m);});
   own.on("error",fail);own.on("exit",fail);
   own.unref();
  }catch{fail();}
 }
 return async(key,first,last)=>{
  if(last-first+1>slotBytes)return fallback(key,first,last);
  start();
  if(broken)return fallback(key,first,last);
  const slot=free.length?free.shift():await new Promise(r=>waiting.push(r));
  let done=false;const give=()=>{if(!done){done=true;release(slot);}};
  if(broken){give();return fallback(key,first,last);}
  const m=await new Promise(resolve=>{
   const id=++nextId;pending.set(id,{resolve});worker.ref();
   worker.postMessage({id,key,start:first,end:last,slot});
  });
  if(m.failed){give();return fallback(key,first,last);}
  if(m.error){give();throw Error(m.error);}
  if(m.missing){give();return null;}
  return {bytes:Buffer.from(buffers[slot],0,m.length),total:m.total,release:give};
 };
}
module.exports={rangeReader,SLOT_BYTES};
