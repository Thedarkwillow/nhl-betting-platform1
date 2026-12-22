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
test("compare detects shifted ordinals by VLR map id and abstains when the page is not usable",()=>{
 const old={games:[{gameNum:1,vlrGameId:12},{gameNum:2,vlrGameId:13}]},live=(games,m={})=>({match:{final:true,orderVerified:true,...m},games});
 const three=[{gameNum:1,vlrGameId:11},{gameNum:2,vlrGameId:12},{gameNum:3,vlrGameId:13}];
 assert.equal(A.compare(old,live(three)),"ordinals_shifted");
 assert.equal(A.compare({games:[three[0],three[1]]},live(three)),"ordinals_same_extra_maps");
 assert.equal(A.compare({games:three},live(three)),"ordinals_same");
 assert.equal(A.compare({games:[{gameNum:1,vlrGameId:99}]},live(three)),"map_ids_differ");
 assert.equal(A.compare(old,live([],{orderVerified:false})),"live_order_unverified");
 assert.equal(A.compare(old,live(three,{final:false})),"live_not_final");
});
test("live verification is bounded, stops on 429 and writes nothing",async()=>{
 const m=new Map(),put=(k,v)=>m.set(k,Buffer.from(JSON.stringify(v)));
 [1,2,3].forEach(i=>{put("d"+i,doc(i,[g(1,13,5)],{incompleteRows:1}));put(V.BASE+"/index/"+i+".json",{matchId:i,key:"d"+i});});
 const size=m.size,a={read:async k=>m.get(k)??null},res=s=>({status:s,arrayBuffer:async()=>Buffer.from("")});
 const one=await A.audit(a,{live:true,pause:async()=>{},maxRequests:1,client:async()=>res(404)});
 assert.deepEqual([one.live.requests,one.live.stopped,one.live.failures.http_404],[1,"request_budget",1]);
 const r=await A.audit(a,{live:true,pause:async()=>{},client:async()=>res(429)});
 assert.deepEqual([r.live.requests,r.live.stopped,m.size],[1,"http_429",size]);
});
