"use strict";
// Temporary, read-only: builds the qualification report on the real archive, keeps every write in memory, logs aggregates.
const {archiveFrom}=require("./morning-board-identity-join.cjs"),R=require("./report-model-qualification.cjs"),C=require("../src/qualification-public-report.cjs");
(async()=>{
 const a=archiveFrom(process.env),written=new Map();
 const ro=new Proxy(a,{get:(t,k)=>{const v=Reflect.get(t,k);
  if(k==="putIfAbsent")return async(key,b)=>{written.set(key,b);return true;};
  if(/^(put|write|delete)/i.test(String(k)))return ()=>{throw Error("probe_write_denied");};
  return typeof v==="function"?v.bind(t):v;}});
 const phase=p=>console.log(JSON.stringify({p,s:Math.round(process.uptime()),heapMiB:Math.round(process.memoryUsage().heapUsed/1048576),rssMiB:Math.round(process.memoryUsage().rss/1048576)}));
 const r=await R.run(ro,{phase}),full=C.fullDocument(r),pub=C.compact(r,full);
 console.log(JSON.stringify({publicBytes:C.encode(pub).length,fullReport:pub.fullReport,slices:r.slices.length,publicSlices:pub.slices.length,qualified:r.qualifiedSlices,beatsNeutral:r.qualifiedBeatingNeutral,settled:r.qualifiedOnSettledSlates,maxRssMiB:Math.round(process.resourceUsage().maxRSS/1024)}));
 const by={};for(const s of r.slices){const k=[s.platform,s.tier,s.offeredPayout?.status??"none"].join("|"),b=by[k]??={slices:0,rows:0,unpriced:0,leanMismatch:0};b.slices++;b.rows+=s.offeredPayout?.rows??0;b.unpriced+=s.offeredPayout?.unpriced??0;
  if(s.offeredPayout?.rows&&s.offeredPayout.rows+s.offeredPayout.unpriced!==s.offeredLean.rows)b.leanMismatch++;}
 console.log(JSON.stringify(by));
 for(const s of r.slices)if(s.platform==="Underdog"&&s.frozen&&(s.qualified||s.offeredPayout?.ci95&&s.offeredPayout.payoutAdjusted>=.52))console.log("SLICE "+JSON.stringify([s.model,s.sport,s.tier,s.market,s.slates,s.qualified,s.offeredPayout]));
 const std=r.slices.filter(s=>s.platform==="Underdog"&&s.tier==="standard"&&s.offeredPayout?.meanMultiplier!=null&&s.offeredPayout.meanMultiplier!==1);console.log("standard slices with a multiplier other than 1: "+std.length);
})().catch(e=>{console.error("probe_failed "+String(e?.message).replace(/[^A-Za-z0-9 _.:-]/g,"").slice(0,160));process.exitCode=1;});
