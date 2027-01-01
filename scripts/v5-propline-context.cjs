"use strict";
// Archive-only read, exact line/identity and current two-sided quotes, no new provider calls.
const {read}=require("./read-propline-consensus.cjs"),{prepareOfferLookup}=require("../src/propline-consensus.cjs");
const dt=Date.parse,FIRST=Date.parse("2026-12-20T00:00:00Z"),Q=15*60000;
// The archive is immutable. Share simultaneous reads and a bounded byte cache
// within a single evaluation only. Never cache a validated quote or its as-of
// judgment: each cutoff is checked independently by the original reader.
function memoArchive(a,diagnostics){
 const cache=new Map(),pending=new Map(),maxBytes=32*1024*1024,maxEntries=4096;
 let bytes=0;
 return {read:async(key,options)=>{
  const k=JSON.stringify([key,options?.missingOk===true]);
  if(cache.has(k)){const x=cache.get(k);cache.delete(k);cache.set(k,x);diagnostics.reusedArchiveReads++;return x.value;}
  if(pending.has(k)){diagnostics.reusedArchiveReads++;return pending.get(k);}
  diagnostics.physicalArchiveReads++;
  const promise=Promise.resolve().then(()=>a.read(key,options)).then(value=>{
   const size=Buffer.isBuffer(value)?value.length:0;
   if((value==null||Buffer.isBuffer(value))&&size<=maxBytes){
    while(cache.size&&(bytes+size>maxBytes||cache.size>=maxEntries)){
     const first=cache.keys().next().value;bytes-=cache.get(first).size;cache.delete(first);
    }
    cache.set(k,{value,size});bytes+=size;
   }
   return value;
  }).finally(()=>pending.delete(k));
  pending.set(k,promise);
  return promise;
 }};
}
async function lookup(a,offers,clockOf=g=>g.asOf,{limit=180}={}){
 const key=(g,t)=>JSON.stringify([g.sport,dt(t)]),cache=new Map(),diagnostics={requested:0,retained:0,unavailable:0,matched:0,receiptChecks:{},offerChecks:{},offerStages:{}};
 const add=(group,sport,reason)=>{const x=group[sport]??={};x[reason]=(x[reason]??0)+1;};
 const keys=new Map();
 for(const g of offers){const t=clockOf(g);if(["NBA","NHL","NFL"].includes(g.sport)&&dt(t)>=FIRST&&dt(t)<dt(g.startAt)-900000)keys.set(key(g,t),{sport:g.sport,t:new Date(dt(t)).toISOString()});}
 // Budget by actual archive quarter-hour, not arbitrary timestamps inside it.
 // Keep a separate hard exact-clock ceiling so computational work stays bounded.
 if(!Number.isSafeInteger(limit)||limit<0||limit>180)throw Error("invalid_consensus_budget");
 const sorted=[...keys.entries()].sort((a,b)=>dt(b[1].t)-dt(a[1].t));
 const quarter=x=>JSON.stringify([x.sport,Math.floor(dt(x.t)/Q)]),quarters=new Set(),selected=new Set(),latest=[];
 for(const entry of sorted){
  const bucket=quarter(entry[1]);quarters.add(bucket);
  if(latest.length>=limit*4)continue;
  if(!selected.has(bucket)){if(selected.size>=limit)continue;selected.add(bucket);}
  latest.push(entry);
 }
 diagnostics.candidateClocks=keys.size;diagnostics.omittedByLimit=keys.size-latest.length;
 diagnostics.candidateQuarterHours=quarters.size;diagnostics.requestedQuarterHours=selected.size;
 diagnostics.physicalArchiveReads=0;diagnostics.reusedArchiveReads=0;
 const shared=memoArchive(a,diagnostics);
 // Bounded concurrency; fail closed on any unverified receipt.
 let p=0;await Promise.all(Array.from({length:Math.min(6,latest.length)},async()=>{while(p<latest.length){const [k,x]=latest[p++];diagnostics.requested++;
  try{const rows=await read(shared,x.sport,x.t,{count:reason=>add(diagnostics.receiptChecks,x.sport,reason)});if(rows.length){cache.set(k,prepareOfferLookup(rows));diagnostics.retained++;}else diagnostics.unavailable++;}catch(error){diagnostics.unavailable++;add(diagnostics.receiptChecks,x.sport,error?.name==="SyntaxError"?"invalid_json":"read_failed");}
 }}));
 return {diagnostics,forOffer:g=>{const t=clockOf(g),prepared=cache.get(key(g,t));if(!prepared)return null;const r=prepared(g,t,reason=>add(diagnostics.offerStages,g.sport,reason));if(r)diagnostics.matched++;add(diagnostics.offerChecks,g.sport,r?"exact_quote_matched":"exact_quote_unmatched");return r;}};
}
module.exports={lookup};

