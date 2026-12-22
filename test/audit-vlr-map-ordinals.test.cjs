"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const A=require("../scripts/audit-vlr-map-ordinals.cjs"),V=require("../scripts/collect-vlr-valorant.cjs");
const g=(gameNum,team1Score,team2Score)=>({gameNum,team1Score,team2Score});
const doc=(matchId,games,excluded={},match={})=>({match:{matchId,final:true,datetime:"2026-12-10T10:00:00Z",...match},games,players:[],excluded:{noScore:0,incompleteRows:0,...excluded}});
test("classifies documents from their own counts and series shape",()=>{
 assert.equal(A.classify(doc(1,[g(1,13,5),g(2,13,9)],{noScore:1})),"series_shape_consistent");
 assert.equal(A.classify(doc(1,[g(1,13,5),g(2,9,13),g(3,13,9)])),"series_shape_consistent");
 assert.equal(A.classify(doc(1,[g(1,13,5),g(2,13,9)],{incompleteRows:1})),"possibly_shifted");
 assert.equal(A.classify(doc(1,[g(1,13,5),g(2,9,13)],{noScore:1})),"shape_inconsistent");
 assert.equal(A.classify(doc(1,[g(1,13,5)],{noScore:2})),"shape_inconsistent");
 assert.equal(A.classify(doc(1,[g(1,13,5)],{},{final:false})),"not_final");
 assert.equal(A.classify(doc(1,[g(1,13,5)],{incompleteRows:1},{orderVerified:true})),"explicit_ordinals");
 assert.equal(A.classify({match:{matchId:1,final:true},games:[g(1,13,5)]}),"no_exclusion_counts");
});
test("audit joins original results by match id, reads only and prints no identifiers",async()=>{
 const m=new Map(),put=(k,v)=>m.set(k,Buffer.from(JSON.stringify(v)));
 [doc(987651,[g(1,13,5),g(2,13,9)]),doc(987652,[g(1,13,5),g(2,13,9)],{incompleteRows:1})].forEach((d,i)=>{put("d"+i,d);put(V.BASE+"/index/"+(i+1)+".json",{matchId:d.match.matchId,key:"d"+i});});
 const B="morning/esports-valorant-forecast-v1";
 put(B+"/index/1.json",{key:"f1"});put("f1",{rows:[["a",987651],["b",987652],["c",987653],["d",987652]].map(([offerKey,matchId])=>({offerKey,bp:{matchId}}))});
 put(B+"/grades/"+crypto.createHash("sha256").update("f1").digest("hex").slice(0,32)+".json",{results:[{offerKey:"a",status:"graded"},{offerKey:"b",status:"graded"},{offerKey:"c",status:"void"},{offerKey:"d",status:"excluded"}]});
 const r=await A.audit({read:async k=>m.get(k)??null});
 assert.deepEqual(r.documents,{series_shape_consistent:1,possibly_shifted:1});
 assert.deepEqual(r.results,{series_shape_consistent:{graded:1},possibly_shifted:{graded:1},match_not_archived:{void:1}});
 assert.deepEqual([r.matches,r.gradeDocs,r.matchesNeedingReviewWithResults,r.written,r.requests],[2,1,1,0,0]);
 assert.ok(!/98765/.test(JSON.stringify(r)));
});
