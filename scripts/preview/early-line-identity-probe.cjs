"use strict";
// Temporary read-only probe (counts only, no archive writes, no provider requests).
const {archiveFrom,rosterJoin}=require("../morning-board-identity-join.cjs"),W=require("../early-line-watch.cjs"),M=require("../morning-paper-research.cjs");
const {offers:under}=require("../morning-underdog-paper-input.cjs"),I=require("../current-independent-identity.cjs"),D=require("../diagnose-native-identity-misses.cjs");
const dt=Date.parse,hk=e=>JSON.stringify([e.platform,e.sport,e.offerId]);
(async()=>{
 const a=archiveFrom(process.env);
 for(const [date,slot] of [["2026-12-19","06"],["2026-12-21","06"],["2026-12-22","06"]])console.log(JSON.stringify(await D.lanes(a,{date,slot})));
 for(const date of ["2026-12-21","2026-12-22","2026-12-23"]){
  const ev=new Map();for(const d of [W.prevDate(date),date])for(const doc of await W.readEvents(a,d))for(const e of doc.events??[])if(e.type==="new_offer")ev.set(hk(e),e);
  for(let i=0;i<2000;i++){const x=await W.readJson(a,W.PREFIX+"/"+date+"/scores/index/"+i+".json");if(!x)break;
   const s=await W.readJson(a,x.key),at=s.startedAt,id=await I.asOfIdentity(a,at),out={date,i,at,handled:x.handled.length,joinStates:s.joinStates,archiveEvents:id.diagnostics.archiveEvents,packets:id.diagnostics.digests.length,identityObserved:{},groups:{}};
   for(const e of id.events){const k=e.sport+"|"+e.observedAt+"|"+(e.source??"local").slice(0,24);out.identityObserved[k]=(out.identityObserved[k]??0)+1;}
   for(const sport of ["NBA","NHL","NFL"])for(const platform of ["PrizePicks","Underdog"]){
    const offers=[],clock=[],seen=new Set();for(const k of x.handled){const e=ev.get(k);if(!e||e.sport!==sport||e.platform!==platform)continue;
     const o=platform==="PrizePicks"?M.fromPartner(sport,[e.source],e.observedAt,{allTiers:true})[0]:under({rows:[e.source],at:e.observedAt,sport},at,sport,{allTiers:true})[0];if(o?.identity&&!seen.has(o.offerId)){seen.add(o.offerId);offers.push(o);clock.push(o.identity.observedAt);}}
    if(!offers.length)continue;
    const alt=offers.map(o=>({...o,identity:{...o.identity,observedAt:at}})),now=rosterJoin(sport,offers,id.events,at),after=rosterJoin(sport,alt,id.events,at),ok=new Set(after.resolved.map(r=>r.offerId)),had=new Map(now.resolved.map(r=>[r.offerId,r])),ahead={};
    let same=0,lost=0,changed=0;const af=new Map(after.resolved.map(r=>[r.offerId,r]));for(const [k,r] of had){const n=af.get(k);if(!n)lost++;else if(n.playerId===r.playerId&&n.eventId===r.eventId)same++;else changed++;}
    for(const o of offers)if(!ok.has(o.offerId)){const h=Math.ceil((dt(o.identity.startAt)-dt(at))/86400000)+"d";ahead[h]=(ahead[h]??0)+1;}
    out.groups[platform+"|"+sport]={offers:offers.length,now:now.counts,after:after.counts,same,lost,changed,unmatchedAfterDaysAhead:ahead,seenFrom:clock.sort()[0],seenTo:clock.at(-1)};}
   console.log(JSON.stringify(out));}
 }
})().catch(e=>{console.error(e?.message);process.exitCode=1;});
