"use strict";
// Temporary read-only probe (removed before merge): builds the qualification report in memory at a fixed clock and prints
// Fixed closed clock so both versions read the same documents.
// phase heap use and one SHA-256 per report section. Nothing is written or published.
const {createHash}=require("node:crypto"),path=require("node:path");
const root=path.resolve(process.argv[2]),now=new Date(process.argv[3]);if(!Number.isFinite(now.getTime()))throw Error("clock");
const {archiveFrom}=require(root+"/scripts/morning-board-identity-join.cjs"),{run}=require(root+"/scripts/report-model-qualification.cjs");
const phase=(p,c={})=>console.log(JSON.stringify({phase:p,s:Math.round(process.uptime()),heap:Math.round(process.memoryUsage().heapUsed/1048576),...c}));
let peak=0;setInterval(()=>{peak=Math.max(peak,process.memoryUsage().heapUsed);},500).unref();
(async()=>{const inner=archiveFrom(process.env),a=new Proxy(inner,{get(t,k){if(/put/i.test(String(k)))return async()=>{throw Error("probe_is_read_only");};const v=t[k];return typeof v==="function"?v.bind(t):v;}});
 const r=await run(a,{now:()=>now,phase}),plain=JSON.parse(JSON.stringify(r,(k,v)=>k==="availableHeapMiB"?undefined:v));
 for(const [k,v] of Object.entries(plain))console.log(JSON.stringify({section:k,sha256:createHash("sha256").update(JSON.stringify(v)).digest("hex"),status:v?.status}));
 console.log(JSON.stringify({done:true,slices:r.slices.length,qualified:r.qualifiedSlices,gradeSources:r.gradeSources,peakMiB:Math.round(peak/1048576)}));
})().catch(e=>{console.error(JSON.stringify({failed:/^[a-z_0-9]+$/.test(e?.message)?e.message:e?.name}));process.exitCode=1;});
