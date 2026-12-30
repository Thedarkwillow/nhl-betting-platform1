"use strict";
// Temporary, read-only, counts only.
const {archiveFrom}=require("../morning-board-identity-join.cjs"),R=require("../report-model-qualification.cjs"),run=require("../v5-prior-profile-fit-research.cjs").run,C=require("../../src/qualification-public-report.cjs");
const crypto=require("node:crypto"),T="2026-12-30T08:47:40.772Z",t=Date.parse(T),mode=process.argv[2],a=archiveFrom(process.env);
const mb=()=>{const m=process.memoryUsage();return {heap:Math.round(m.heapUsed/1048576),rss:Math.round(m.rss/1048576)};};
const strip=r=>({status:r.status,reason:r.reason,failureStage:r.failureStage,failureCode:r.failureCode,reads:r.reads,downloads:r.downloads,documents:r.documents,rows:r.rows,verifiedRows:r.verifiedRows,unsupported:r.unsupported,outside:r.outsideAuditClockDocuments,rejected:r.rejected,results:r.results?.length});
(async()=>{const s=Date.now(),say=(k,x)=>console.log(JSON.stringify({k,seconds:Math.round((Date.now()-s)/1000),...mb(),...x}));
 if(mode==="once"||mode==="raw"){
  const h=crypto.createHash("sha256"),F=require("../../src/v5-prior-profile-fit-research.cjs"),real=F.audit;
  F.audit=(v,...r)=>{for(const x of v)h.update(JSON.stringify(x));const by={};for(const x of v)by[x.row.sport]=(by[x.row.sport]??0)+1;say("evidence",{sports:by});return real(v,...r);};
  let bytes=0,keys=new Map();const b0={read:async(k,o)=>{const b=await a.read(k,o);bytes+=b?.length??0;keys.set(k,b?.length??0);return b;}},src=mode==="once"?R.readOnce(b0):b0;
  const r=await run(src,[],[],{now:t,days:10,maxReads:12000});say(mode,{...strip(r),downloads:src.stats?.downloads,distinctKeys:keys.size,missing:[...keys.values()].filter(x=>!x).length,megabytes:Math.round(bytes/1e6),largest:Math.max(...keys.values()),evidenceSha:h.digest("hex")});
 }else{
  const r=await R.run(a,{now:()=>new Date(t),phase:(p,c)=>{if(!/day/.test(p))say(p,c);}});
  const full=C.fullDocument(r),pub=C.compact(r,full);say("report",{...strip(r.v5PriorProfileResearch),qualified:r.qualifiedSlices,publicBytes:C.encode(pub).length,omitted:pub.fullReport.omittedFromPublicCopy,priorResultBytes:JSON.stringify(r.v5PriorProfileResearch.results).length,statuses:r.v5PriorProfileResearch.results.reduce((m,x)=>(m[x.status]=(m[x.status]??0)+1,m),{})});
 }
})().catch(e=>{console.error(/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified "+e?.name);process.exitCode=1;});
