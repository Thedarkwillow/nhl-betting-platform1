"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
function load(){
 const module={exports:{}};
 const deps={"node:fs":fs,"./morning-board-identity-join.cjs":{},"./publish-paper-grade-performance.cjs":{},"./context-holds.cjs":{},"./public-morning-readiness.cjs":{}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../scripts/report-context-holds.cjs"),"utf8"),{module,require:p=>{if(Object.hasOwn(deps,p))return deps[p];throw Error("unexpected dependency "+p);},Date,Map,Set,Array,Object,JSON,Math,Number});
 return module.exports;
}
const M=load(),t="2026-12-23T12:00:00Z",start="2026-12-23T16:00:00Z";
const g=(id,change={})=>({platform:"PrizePicks",offerId:id,asOf:t,tier:"standard",outcome:"higher",startAt:start,probability:{higher:.7,lower:.3},...change});
const d=(clock,decisions)=>({readbackAt:clock,decisions}),rf=(clock,rows)=>({readbackAt:clock,rows});
const h=(id,hold,reasons=[],change={})=>({platform:"PrizePicks",offerId:id,asOf:t,hold,reasons,...change});
const f=(id,model,pregame,change={})=>({platform:"PrizePicks",offerId:id,asOf:t,model,pregame,...change});
const plain=x=>JSON.parse(JSON.stringify(x));
test("day-at-a-time retention matches original report exactly, including stable ties and shared keys with independent cutoff",async()=>{
 const graded=[g("A"),g("A",{startAt:"2026-12-23T15:00:00Z",outcome:"lower"}),g("B",{outcome:"pending"}),g("C",{outcome:"lower"}),g("D",{tier:"goblin"}),g("E",{outcome:"void"})];
 const holds=[
  [d("2026-12-23T14:00:00Z",[h("A",false,["early"],{teammateImpact:{shift:"higher",withoutTeammateHigherRate:.8}}),h("A",true,["sameEarly"]),h("B",true,["risk"]),h("C",false,["early"])])],
  [d("2026-12-23T15:30:00Z",[h("A",true,["late"]),h("A",false,["lastTie"]),h("C",true,["risk"])]),d("2026-12-23T15:45:00Z",[h("A",true,["exact_cutoff"])]),{decidedAt:"2026-12-23T14:20:00Z",decisions:[h("C",false,["legacy"])]}]
 ];
 const reforecasts=[
  [rf("2026-12-23T14:00:00Z",[f("A",.7,.6),f("B",.5,.5,{action:"abstain"}),f("C",.5,.4,{marketImpliedProbability:.45,lineMoveSignal:"lower"}),f("D",.7,.8)])],
  [rf("2026-12-23T15:30:00Z",[f("A",.7,.8,{contextStatus:"stale"}),f("A",.7,.9,{source:"underdog_variant_implied"}),f("E",.5,.5,{action:"abstain"})]),rf("2026-12-23T15:45:00Z",[f("A",.7,0)]),{decidedAt:"2026-12-23T14:20:00Z",rows:[f("C",.5,.2,{marketImpliedProbability:.25})]}]
 ];
 const expected={decisionDocs:holds.flat().length,...M.evaluate(graded,holds.flat()),pregameReforecast:M.evaluateReforecast(graded,reforecasts.flat())};
 const calls=[];
 const actual=await M.evaluateArchive(graded,[0,1],{readHolds:async i=>{calls.push("hold"+i);return holds[i];},readReforecasts:async i=>{calls.push("reforecast"+i);return reforecasts[i];}});
 a.deepEqual(plain(actual),plain(expected));a.deepEqual(calls,["hold0","reforecast0","hold1","reforecast1"]);
 a.equal(actual.lastBeforeStart.covered,3);a.equal(actual.pregameReforecast.covered,5);
});
test("retained decisions are bounded by exact grade cutoffs, not history length or unused offers",()=>{
 const s=M.selection([g("A"),g("A",{startAt:"2026-12-23T15:00:00Z"})],"holds");
 for(let i=0;i<100;i++)s.ingest([d("2026-12-23T14:00:00Z",[h("A",i%2===0,["reason"],{unused:"x".repeat(1000)}),h("unused",true,["irrelevant"])])]);
 const docs=s.documents();a.equal(s.docCount,100);a.equal(docs.length,2);a.ok(docs.every(q=>q.decisions[0].offerId==="A"&&!Object.hasOwn(q.decisions[0],"unused")));
 a.equal(docs[0].decisions[0].hold,true);a.equal(docs[1].decisions[0].hold,false);
});
test("deterministic scattered date order, legacy clocks and different cutoff buckets preserve full batch metrics",async()=>{
 const base=Date.parse(t),clock=m=>new Date(base+m*60000).toISOString(),graded=[];
 for(let i=0;i<40;i++)graded.push(g("P"+(i%8),{startAt:clock(60+i*5),outcome:["higher","lower","push","void","pending"][i%5],tier:i%11===0?"goblin":"standard",probability:{higher:(i%7+1)/10,lower:1-(i%7+1)/10}}));
 const holds=[],rfcs=[];
 for(let day=0;day<22;day++){
  const hd=[],rd=[];
  for(let j=0;j<5;j++){
   const time=clock(((day*7+j*37)%25)*10);
   const decisions=[],rows=[];
   for(let i=0;i<12;i++){
    const id="P"+(i%8),hold=(i+j+day)%3===0;
    decisions.push(h(id,hold,[hold?"risk":"clear"],{teammateImpact:(i+j)%4===0?{shift:i%2?"higher":"lower",withoutTeammateHigherRate:.2+i/20}:null}));
    rows.push(f(id,.1+(i%7)/10,.2+(j%6)/10,{marketImpliedProbability:j%2?.6:null,action:i%5===0?"abstain":"score",contextStatus:j%3?"fresh":"stale",lineMoveSignal:i%3===0?"higher":null}));
   }
   hd.push(j%2?d(time,decisions):{decidedAt:time,decisions});
   rd.push(j%2?rf(time,rows):{decidedAt:time,rows});
  }
  holds.push(hd);rfcs.push(rd);
 }
 const actual=await M.evaluateArchive(graded,Array.from({length:22},(_,i)=>i),{readHolds:async i=>holds[i],readReforecasts:async i=>rfcs[i]});
 a.deepEqual(plain(actual),plain({decisionDocs:110,...M.evaluate(graded,holds.flat()),pregameReforecast:M.evaluateReforecast(graded,rfcs.flat())}));
});
test("a digest-verified but malformed decision document still fails closed",async()=>{
 await a.rejects(M.evaluateArchive([g("A")],[0],{readHolds:async()=>[{readbackAt:"invalid"}],readReforecasts:async()=>[]}),/iterable/);
});
