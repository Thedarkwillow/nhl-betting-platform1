"use strict";
// Archive-only read, exact line/identity and current two-sided quotes, no new provider calls.
const {read}=require("./read-propline-consensus.cjs"),{prepareOfferLookup}=require("../src/propline-consensus.cjs");
const dt=Date.parse,FIRST=Date.parse("2026-12-20T00:00:00Z");
async function lookup(a,offers,clockOf=g=>g.asOf,{limit=180}={}){
 const key=(g,t)=>JSON.stringify([g.sport,dt(t)]),cache=new Map(),diagnostics={requested:0,retained:0,unavailable:0,matched:0,receiptChecks:{},offerChecks:{},offerStages:{}};
 const add=(group,sport,reason)=>{const x=group[sport]??={};x[reason]=(x[reason]??0)+1;};
 const keys=new Map();
 for(const g of offers){const t=clockOf(g);if(["NBA","NHL","NFL"].includes(g.sport)&&dt(t)>=FIRST&&dt(t)<dt(g.startAt)-900000)keys.set(key(g,t),{sport:g.sport,t:new Date(dt(t)).toISOString()});}
 const latest=[...keys.entries()].sort((a,b)=>dt(b[1].t)-dt(a[1].t)).slice(0,limit);
 diagnostics.candidateClocks=keys.size;diagnostics.omittedByLimit=keys.size-latest.length;
 // Bounded concurrency; fail closed on any unverified receipt.
 let p=0;await Promise.all(Array.from({length:Math.min(6,latest.length)},async()=>{while(p<latest.length){const [k,x]=latest[p++];diagnostics.requested++;
  try{const rows=await read(a,x.sport,x.t,{count:reason=>add(diagnostics.receiptChecks,x.sport,reason)});if(rows.length){cache.set(k,prepareOfferLookup(rows));diagnostics.retained++;}else diagnostics.unavailable++;}catch(error){diagnostics.unavailable++;add(diagnostics.receiptChecks,x.sport,error?.name==="SyntaxError"?"invalid_json":"read_failed");}
 }}));
 return {diagnostics,forOffer:g=>{const t=clockOf(g),prepared=cache.get(key(g,t));if(!prepared)return null;const r=prepared(g,t,reason=>add(diagnostics.offerStages,g.sport,reason));if(r)diagnostics.matched++;add(diagnostics.offerChecks,g.sport,r?"exact_quote_matched":"exact_quote_unmatched");return r;}};
}
module.exports={lookup};
