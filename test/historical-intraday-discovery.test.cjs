"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {scanHistoricalIntraday:scan}=require("../src/historical-intraday-discovery.cjs");
const params=(o={})=>({dates:[["new",new Set(["n"])],["old",new Set(["o"])]],keysForDate:d=>Array.from({length:12},(_,i)=>d+i),read:async()=>({bytes:1}),retain:()=>{},priority:()=>keys=>keys.has("o")?2:1,perDate:8,additional:2,budgetMs:12000,...o});
test("keeps all initial reads and prioritizes unresolved dates for deeper exact archive discovery",async()=>{
 const read=[],retained=[];
 const r=await scan(params({read:async k=>{read.push(k);return {bytes:3,id:k};},retain:({id})=>retained.push(id)}));
 a.deepEqual(read,[...Array.from({length:8},(_,i)=>"new"+i),...Array.from({length:10},(_,i)=>"old"+i)]);
 a.deepEqual(retained,read);a.equal(new Set(read).size,read.length);
 a.equal(r.additionalDocuments,2);a.equal(r.documents,18);a.equal(r.bytesRead,54);a.equal(r.fullyProbedDays,0);a.equal(r.completeDiscovery,false);
});
test("counts missing keys as probed, but never claims exhaustive discovery for unread keys",async()=>{
 const r=await scan(params({read:async k=>Number(k.replace(/^[a-z]+/,""))<9?{bytes:1}:null,additional:4}));
 a.equal(r.documents,18);a.equal(r.keysProbed,24);a.equal(r.fullyProbedDays,2);a.equal(r.completeDiscovery,true);
});
test("additional reads share original budget and errors fail closed",async()=>{
 let t=0;
 const r=await scan(params({clock:()=>t,budgetMs:17,read:async()=>{t++;return {bytes:1};},additional:10}));
 a.equal(r.documents,17);a.equal(r.additionalDocuments,1);a.equal(r.budgetLimited,true);a.equal(r.completeDiscovery,false);
 await a.rejects(scan(params({read:async()=>{throw Error("bad archive");}})),/bad archive/);
});
