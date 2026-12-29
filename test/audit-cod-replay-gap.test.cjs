"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const G=require("../scripts/audit-cod-replay-gap.cjs"),C=require("../src/esports-cod-offers.cjs"),{sha}=require("../scripts/morning-board-identity-join.cjs");
const T0=Date.parse("2026-01-01T00:00:00Z"),DAY=86400000;
// 4 teams x 4 players, three maps per match. Late documents were played early but collected after the forecast.
function league(n,{late=()=>false,boost=0}={}){
 const docs=[];for(let i=0;i<n;i++){const t1=1+i%4,t2=1+(i+1)%4,at=T0+i*DAY,isLate=late(i),games=[],players=[];
  for(let g=1;g<=3;g++){games.push({gameNum:g,modeId:g,team1Id:t1,team2Id:t2,team1Score:250,team2Score:200});
   for(const tm of [t1,t2])for(let k=0;k<4;k++)players.push({gameNum:g,teamId:tm,playerId:tm*10+k,playerTag:"p",kills:14+(i*7+k*5+g*3+tm)%11+(isLate?boost:0),deaths:20});}
  docs.push({match:{matchId:100+i,datetime:new Date(at).toISOString()},observedAt:new Date(isLate?T0+300*DAY:at+3600000).toISOString(),games,players});}
 return docs;
}
const clock=T0+100*DAY;
function archive(docs,{at=clock,forecastDocs=docs}={}){
 const known=G.observedBy(forecastDocs,at),m=C.historyMatches(known,[],at),fit=C.fitState(m),B="morning/esports-cod-forecast-v1",key=B+"/x/COD-1.json",store=new Map();
 const rows=[10,11,20,21].map(p=>({offerKey:"k"+p,startAt:new Date(at+DAY).toISOString(),line:60.5,maps:[1,2,3],modes:["1","2","3"],tier:"standard",bp:{matchId:900,playerId:p,teamId:Math.floor(p/10),opponentId:p<20?2:1},
  forecast:C.forecastOffer(fit,m,{playerId:p,opponentId:p<20?2:1,maps:[1,2,3],modes:["1","2","3"],line:60.5})}));
 store.set(B+"/index/1.json",JSON.stringify({key,at:new Date(at).toISOString()}));
 store.set(key,JSON.stringify({forecastAt:new Date(at).toISOString(),modelRevision:"r1",history:{matches:m.length,fullMatches:m.length},rows}));
 store.set(B+"/grades/"+sha(Buffer.from(key)).slice(0,32)+".json",JSON.stringify({results:rows.map((r,i)=>({offerKey:r.offerKey,status:"graded",actual:58+i*2,outcome:58+i*2>60.5?"higher":"lower"}))}));
 return {read:async(k,o)=>store.has(k)?Buffer.from(store.get(k)):(o?.missingOk?null:(()=>{throw Error("missing");})())};
}
test("the rebuild reproduces a frozen forecast exactly from the documents held at its clock",async()=>{
 const docs=league(140),r=await G.run(archive(docs),{docs});
 a.equal(r.comparedRows,4);a.equal(r.archivedByFreeze.meanAbsoluteDifference,0);a.equal(r.archivedByFreeze.within005,4);a.equal(r.archivedNow.meanAbsoluteDifference,0);
 a.deepEqual(r.archivedByFreeze.score,r.frozen.score);a.equal(r.clocks[0].frozenMatches,r.clocks[0].archivedByFreeze);
});
test("documents collected later explain a gap only in the archivedNow rebuild; later matches never enter",async()=>{
 const docs=league(140,{late:i=>i%3===0,boost:8}),r=await G.run(archive(docs),{docs});
 a.equal(r.archivedByFreeze.meanAbsoluteDifference,0);a.ok(r.archivedNow.meanDifference>1);
 a.equal(r.clocks[0].archivedNow,100);a.ok(r.clocks[0].archivedByFreeze<70);
 const cut=await G.run(archive(docs),{docs:docs.slice(0,100)});a.deepEqual(cut.archivedNow,r.archivedNow);
});
test("a document without a collection time is counted and never treated as held at the clock",async()=>{
 const docs=league(140);const ar=archive(docs);delete docs[5].observedAt;const r=await G.run(ar,{docs});
 a.equal(r.documentsWithoutObservedAt,1);a.equal(r.clocks[0].archivedByFreeze,99);
});
test("output carries no identifiers",async()=>{
 const docs=league(140),r=await G.run(archive(docs),{docs});a.ok(!/"(playerId|matchId|teamId|offerKey)"/.test(JSON.stringify(r)));
 a.throws(()=>G.validatePublic({...r,x:{playerId:1}}),/cod_replay_gap_contract/);
});
