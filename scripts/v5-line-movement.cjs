"use strict";
// How far an offer's line has moved since the early-line watcher first saw it. Archive reads only: the watcher already
// stores each new offer's first line and every change every 15 minutes. Only what was stored before the offer's clock
// counts, and an offer the watcher did not see open has no movement rather than zero movement.
const {dayClock}=require("./public-morning-readiness.cjs"),L=require("../src/early-line-ledger.cjs"),W=require("./early-line-watch.cjs");
const dt=Date.parse,key=o=>JSON.stringify([o.platform,o.sport,String(o.offerId)]);
async function load(a,dates,{concurrency=6}={}){
 const first=new Map(),counts={days:0,documents:0,offers:0,unreadable:0};
 const put=(o,line,at)=>{if(!Number.isFinite(line)||!Number.isFinite(dt(at)))return;const k=key(o),old=first.get(k);if(!old||dt(at)<old.at)first.set(k,{line,at:dt(at)});};
 const list=[...new Set(dates)].filter(d=>d>="2026-12-14");let p=0;
 await Promise.all(Array.from({length:Math.min(concurrency,list.length)},async()=>{while(p<list.length){const d=list[p++];
  try{const base=await W.readJson(a,W.baseKey(d));if(!base||base.kind!==L.KIND_BASE)continue;counts.days++;
   for(const o of Object.values(base.state?.offers??{}))put(o,o.firstLine,o.firstSeenAt);
   for(const doc of await W.readEvents(a,d)){if(doc.kind!==L.KIND_EVENTS)continue;counts.documents++;for(const e of doc.events??[])if(e.type==="new_offer")put(e,e.line,e.at);}
  }catch{counts.unreadable++;}}}));
 counts.offers=first.size;
 return {counts,forOffer:g=>{const x=first.get(key(g));return x&&x.at<dt(g.asOf)&&Number.isFinite(g.line)?{open:x.line,moved:g.line-x.line,hours:(dt(g.asOf)-x.at)/3600000}:null;}};
}
const datesFor=offers=>[...new Set(offers.map(g=>dayClock(dt(g.asOf)).date))];
module.exports={load,datesFor};
