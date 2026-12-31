"use strict";
// Temporary, read-only: runs the participation resolver on the real archive with all writes kept in memory, then
// grades the posted picks of Dec 26 and Dec 28 with the receipts it would have written. Counts only.
const W=require("../goblin-watchlist-record.cjs"),R=require("../resolve-pending-participation.cjs"),M=require("../morning-paper-research.cjs"),{archiveFrom}=require("../morning-board-identity-join.cjs");
const real=archiveFrom(process.env),mem=new Map(),log=x=>console.log(JSON.stringify(x)),t0=Date.now();
const a=new Proxy(real,{get(t,k){
 if(k==="read")return async(key,o)=>mem.has(key)?mem.get(key):t.read(key,o);
 if(k==="putIfAbsent")return async(key,b)=>{if(mem.has(key))return false;mem.set(key,Buffer.from(b));return true;};
 if(/put|write|delete/i.test(String(k)))return ()=>{throw Error("read_only_preview");};
 const v=t[k];return typeof v==="function"?v.bind(t):v;}});
(async()=>{
 const r=await R.run(a);log({ms:Date.now()-t0,watchlist:r.watchlist,pendingExamined:r.pendingExamined,voided:r.voided,settledZero:r.settledZero,part:!!r.part});
 const now=Date.now(),part=await R.readParticipation(a,now,8),finals=M.history(require("node:path").resolve(__dirname,"../.."),new Date(now).toISOString(),{sport:"NFL"});
 const slots={};for(const doc of mem.values())for(const g of JSON.parse(doc).grades??[]){const k=[g.slot,g.sport,g.market,g.outcome,g.settlement.reason].join("|");slots[k]=(slots[k]??0)+1;}log({newReceipts:slots});
 for(const date of ["2026-12-26","2026-12-28"]){const picks=(await W.readPosts(a,date)).filter(p=>p.sport==="NFL"&&p.candidateId&&p.playerId!=null);
  const c={};for(const g of W.gradePicks(picks,new Map(picks.map(p=>[W.pickKey(p),{playerId:p.playerId,eventId:p.eventId,startAt:p.gameStartAt}])),finals,now,part))c[g.outcome]=(c[g.outcome]??0)+1;log({date,nflExactPicks:picks.length,outcomes:c});}
})().catch(e=>{console.error(String(e.stack).slice(0,800));process.exitCode=1;});
