"use strict";
// Temporary read-only probe: load() with the current reader and with main's reader, same clock. Counts, digests, seconds.
const {createHash}=require("node:crypto"),v8=require("node:v8");
(async()=>{
 const [mode,at]=process.argv.slice(2);
 if(mode==="old"){const p=require.resolve("../src/settlement-archive.cjs");require.cache[p]={id:p,filename:p,loaded:true,exports:require("../src/settlement-archive-main.cjs")};}
 const SA=require("../src/settlement-archive.cjs"),rs=SA.readSettlement;
 SA.readSettlement=async(a,k,o)=>{const t=Date.now(),r=await rs(a,k,o),s=(Date.now()-t)/1000;if(s>3)console.log(mode,k.slice(35),s,Math.round((r?.bytes??0)/1e6)+"MB",Math.round(v8.getHeapStatistics().used_heap_size/1048576)+"MiB");return r;};
 const {archiveFrom}=require("./morning-board-identity-join.cjs"),{load}=require("./publish-paper-grade-performance.cjs"),{readGrades}=require("./evaluate-model-challengers.cjs");
 for(const [name,f] of [["load7",a=>load(a,{now:()=>new Date(at),lookbackDays:7})],["load21",a=>load(a,{now:()=>new Date(at),lookbackDays:21})],["readGrades",async a=>{const r=await readGrades(a,Date.parse(at),45);return {rows:r.grades,sources:{docs:r.docs,copies:r.copies}};}]]){
  const t=Date.now(),r=await f(archiveFrom(process.env)),s=(Date.now()-t)/1000,h=createHash("sha256");for(const x of r.rows)h.update(JSON.stringify(x));
  console.log(JSON.stringify({mode,name,seconds:s,rows:r.rows.length,digest:h.digest("hex").slice(0,16),sources:r.sources,heapMiB:Math.round(v8.getHeapStatistics().used_heap_size/1048576),maxRssMiB:Math.round(process.resourceUsage().maxRSS/1024)}));
 }
})().catch(e=>{console.error("probe_failed",/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified");process.exitCode=1;});
