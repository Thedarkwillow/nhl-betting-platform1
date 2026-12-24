"use strict";
// Temporary read-only probe: load() with the current reader and with main's reader, same clock. Counts, digests, seconds.
const {execFileSync}=require("node:child_process"),{createHash}=require("node:crypto"),v8=require("node:v8");
if(!process.argv[2]){
 const at=new Date().toISOString();
 for(const m of ["new","old"])process.stdout.write(execFileSync(process.execPath,["--max-old-space-size=12288",__filename,m,at],{env:process.env,stdio:["ignore","pipe","inherit"],timeout:900000}));
}else (async()=>{
 const [mode,at]=process.argv.slice(2);
 if(mode==="old"){const p=require.resolve("../src/settlement-archive.cjs");require.cache[p]={id:p,filename:p,loaded:true,exports:require("../src/settlement-archive-main.cjs")};}
 const {archiveFrom}=require("./morning-board-identity-join.cjs"),{load}=require("./publish-paper-grade-performance.cjs"),{readGrades}=require("./evaluate-model-challengers.cjs");
 for(const [name,f] of [["load7",a=>load(a,{now:()=>new Date(at),lookbackDays:7})],["load21",a=>load(a,{now:()=>new Date(at),lookbackDays:21})],["readGrades",async a=>{const r=await readGrades(a,Date.parse(at),45);return {rows:r.grades,sources:{docs:r.docs,copies:r.copies}};}]]){
  const t=Date.now(),r=await f(archiveFrom(process.env)),s=(Date.now()-t)/1000,h=createHash("sha256");for(const x of r.rows)h.update(JSON.stringify(x));
  console.log(JSON.stringify({mode,name,seconds:s,rows:r.rows.length,digest:h.digest("hex").slice(0,16),sources:r.sources,heapMiB:Math.round(v8.getHeapStatistics().used_heap_size/1048576),maxRssMiB:Math.round(process.resourceUsage().maxRSS/1024)}));
 }
})().catch(e=>{console.error("probe_failed",/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified");process.exitCode=1;});
