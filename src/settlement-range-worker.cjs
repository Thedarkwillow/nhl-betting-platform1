"use strict";
// Worker half of settlement-range-reader.cjs: downloads one byte range and copies it into a shared slot.
const {parentPort,workerData}=require("node:worker_threads");
const {makeArchive}=require("./morning-r2-archive.cjs");
const archive=makeArchive(workerData.config),slots=workerData.slots.map(s=>new Uint8Array(s));
parentPort.on("message",async({id,key,start,end,slot})=>{
 try{
  const r=await archive.readRange(key,start,end);
  if(r)slots[slot].set(r.bytes);
  parentPort.postMessage(r?{id,length:r.bytes.length,total:r.total}:{id,missing:true});
 }catch(e){parentPort.postMessage({id,error:/^[a-z0-9_]+$/.test(e?.message)?e.message:"r2_transport_failed"});}
});
