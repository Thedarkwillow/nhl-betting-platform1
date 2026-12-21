"use strict";
// Counts-only runtime markers; no source records, identifiers, paths, or error text.
function phaseTracker(evaluator,{emit=x=>console.error(JSON.stringify(x)),clock=()=>performance.now(),memory=()=>process.memoryUsage()}={}){
 return stage=>{
  const started=clock();
  const report=(phase,counts={})=>{
   const m=memory(),safeCounts=Object.fromEntries(Object.entries(counts).filter(([k,v])=>/^[a-zA-Z][a-zA-Z0-9]*$/.test(k)&&Number.isSafeInteger(v)&&v>=0));
   emit({kind:"evaluator_phase",evaluator,stage,phase,elapsedMs:Math.max(0,Math.round(clock()-started)),heapMiB:Math.round(m.heapUsed/1048576),rssMiB:Math.round(m.rss/1048576),externalMiB:Math.round(m.external/1048576),counts:safeCounts});
  };
  report("start");return counts=>report("complete",counts);
 };
}
// Same as the previous per-offer mapping, once per exact start clock. Never key
// by report URL or calendar date: the fallback identity must be known before st.
function memoizeMappedRows(mapRows){
 const byStart=new Map();
 return (st,report)=>{
  if(!byStart.has(st))byStart.set(st,mapRows(st,report));
  return byStart.get(st);
 };
}
module.exports={phaseTracker,memoizeMappedRows};
