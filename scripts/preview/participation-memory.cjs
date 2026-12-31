"use strict";
// Temporary, read-only: runs the participation step on the real archive with the default heap; writes stay in memory.
const {archiveFrom}=require("../morning-board-identity-join.cjs"),v8=require("node:v8");
const real=archiveFrom(process.env),mem=new Map();
const a=new Proxy(real,{get(o,k){
 if(k==="read")return async(key,opt)=>mem.has(key)?mem.get(key):o.read(key,opt);
 if(["putIfAbsent","put","write","delete"].includes(k))return async(key,b)=>{if(k!=="putIfAbsent")throw Error("read_only");if(mem.has(key))return false;mem.set(key,Buffer.from(b));return true;};
 const v=o[k];return typeof v==="function"?v.bind(o):v;}});
let peak=0;const tick=setInterval(()=>{peak=Math.max(peak,process.memoryUsage().heapUsed);},250);const t0=Date.now();
require("../resolve-pending-participation.cjs").run(a).then(r=>{clearInterval(tick);const {diagnostics,...x}=r;
 console.log(JSON.stringify({...x,seconds:Math.round((Date.now()-t0)/1000),peakHeapMB:Math.round(peak/1e6),limitMB:Math.round(v8.getHeapStatistics().heap_size_limit/1e6),blockedWrites:mem.size}));}).catch(e=>{console.error(e?.message);process.exit(1);});
