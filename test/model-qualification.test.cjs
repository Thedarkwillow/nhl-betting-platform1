"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const Q=require("../src/model-qualification.cjs");
const REV={v1:"bfc753a139e7ba6e",v4:"62d35e5e7dc4b7cc"};
test("slices qualify independently; only archived pregame predictions read back 15+ min before start count",()=>{
 const snaps=[],grades=[];
 for(let d=0;d<12;d++)for(let i=0;i<30;i++){const asOf="2026-12-"+String(10+d).padStart(2,"0")+"T14:00:00Z",start="2026-12-"+String(10+d).padStart(2,"0")+"T23:00:00Z",y=(i%10)<7;
  const id="o"+d+"_"+i;snaps.push({readbackAt:"2026-12-"+String(10+d).padStart(2,"0")+"T15:45:00Z",revisions:REV,rows:[{platform:"PrizePicks",tier:"goblin",sport:"NHL",market:"sog",offerId:id,asOf,startAt:start,pHigher:{v4:0.7,v1:0.5}}]});
  grades.push({platform:"PrizePicks",offerId:id,asOf,outcome:y?"higher":"lower",baseline:{higher:0.5,lower:0.5}});}
 const s=Q.evaluate(snaps,grades),v4=s.find(x=>x.model==="v4"),v1=s.find(x=>x.model==="v1");
 a.equal(v4.modelRevision,REV.v4);a.equal(v4.rows,360);a.equal(v4.slates,12);a.equal(v4.qualified,true);a.equal(v1.qualified,false);
 const late=Q.evaluate(snaps.map(x=>({...x,readbackAt:"2026-12-31T00:00:00Z"})),grades);a.equal(late.length,0);
});

test("slices are keyed by the snapshot's exact revision; missing revisions are rejected; V5 never qualifies unfrozen",()=>{
 const snaps=[],grades=[];
 for(let d=0;d<12;d++)for(let i=0;i<30;i++){const day="2026-12-"+String(10+d).padStart(2,"0"),asOf=day+"T14:00:00Z",id="o"+d+"_"+i;
  const revisions={v4:d<6?"62d35e5e7dc4b7cc":"aaaaaaaaaaaaaaaa"};
  snaps.push({readbackAt:day+"T15:45:00Z",revisions,v5:{revision:"bbbbbbbbbbbbbbbb"},rows:[{platform:"PrizePicks",tier:"goblin",sport:"NHL",market:"sog",offerId:id,asOf,startAt:day+"T23:00:00Z",pHigher:{v4:0.7,v5:0.7,v9:0.7}}]});
  grades.push({platform:"PrizePicks",offerId:id,asOf,outcome:(i%10)<7?"higher":"lower",baseline:{higher:0.5,lower:0.5}});}
 const s=Q.evaluate(snaps,grades),v4=s.filter(x=>x.model==="v4");
 a.equal(v4.length,2);a.ok(v4.every(x=>x.slates===6&&x.qualified===false));
 const v5=s.find(x=>x.model==="v5");a.equal(v5.frozen,false);a.equal(v5.qualified,false);a.equal(v5.slates,12);
 a.equal(s.rejected.noRevision,360);a.equal(s.find(x=>x.model==="v9"),undefined);
});
test("every non-counting prediction is classified by sport/platform/tier; identity must agree",()=>{
 const asOf="2026-12-11T14:00:00Z",start="2026-12-11T23:00:00Z",row=(id,extra={})=>({platform:"PrizePicks",sport:"NHL",tier:"goblin",market:"sog",line:1.5,offerId:id,asOf,startAt:start,pHigher:{v1:0.7},...extra});
 const snaps=[{readbackAt:"2026-12-11T16:00:00Z",revisions:{v1:"bfc753a139e7ba6e"},rows:[row("ok"),row("ok2",{pHigher:{v1:0.3}}),row("miss"),row("pend"),row("void"),row("push"),row("nobase"),row("badline"),row("badsport")]},
  {readbackAt:"2026-12-11T22:50:00Z",revisions:{v1:"bfc753a139e7ba6e"},rows:[row("late")]}];
 const G=(id,o,extra={})=>({platform:"PrizePicks",sport:"NHL",market:"sog",line:1.5,offerId:id,asOf,outcome:o,baseline:{higher:0.5,lower:0.5},...extra});
 const grades=[G("ok","higher"),G("ok2","higher"),G("pend","pending"),G("void","void"),G("push","push"),G("nobase","higher",{baseline:null}),G("badline","higher",{line:2.5}),G("badsport","higher",{sport:"NFL"}),G("late","higher")];
 const s=Q.evaluate(snaps,grades),b=s.rejected.byGroup["PrizePicks|NHL|goblin"];
 a.deepEqual(b,{decided:2,missingGrade:1,pending:1,void:1,push:1,missingBaseline:1,identityMismatch:2,lateArchive:1});
 const v1=s.find(x=>x.model==="v1");a.equal(v1.rows,2);a.deepEqual(v1.bySide,{higher:{n:1,won:1},lower:{n:1,won:0}});
});
test("baselines and tier rollup are informational: Always-Higher, model and historical hit rates; row-weighted Brier",()=>{
 const rows=[],grades=[];
 for(let i=0;i<10;i++){const id="b"+i,asOf="2026-12-11T14:00:00Z";
  rows.push({platform:"PrizePicks",tier:"goblin",sport:"NHL",market:i<6?"sog":"points",offerId:id,asOf,startAt:"2026-12-11T23:00:00Z",pHigher:{v1:i<7?0.8:0.3}});
  grades.push({platform:"PrizePicks",offerId:id,asOf,outcome:i<5?"higher":"lower",baseline:{higher:0.6,lower:0.4}});}
 const s=Q.evaluate([{readbackAt:"2026-12-11T15:45:00Z",revisions:{v1:"bfc753a139e7ba6e"},rows}],grades);
 const sog=s.find(x=>x.market==="sog");a.equal(sog.alwaysHigherHitRate,0.8333);a.equal(sog.modelHitRate,0.8333);a.equal(sog.historicalHitRate,0.8333);a.equal(sog.meanP,0.8);
 const [r]=Q.rollup(s);a.equal(r.markets,2);a.equal(r.rows,10);a.equal(r.tier,"goblin");a.equal(r.alwaysHigherHitRate,0.5);a.equal(r.modelHitRate,0.8);a.equal(r.historicalHitRate,0.5);
 a.equal(r.brier,Math.round(s.reduce((t,x)=>t+x.brier*x.rows,0)/10*1e4)/1e4);a.equal(r.qualifiedMarkets,0);
});
