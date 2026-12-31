"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const Q=require("../src/model-qualification.cjs");
const gradeFor=(x,outcome,extra={})=>({platform:x.platform,sport:x.sport,market:x.market,line:x.line,offerId:x.offerId,asOf:x.asOf,startAt:x.startAt,
 eventId:"event-"+x.offerId,playerId:"player-"+x.offerId,period:"full_game",sides:["Higher","Lower"],tier:x.tier,
 outcome,actual:outcome==="higher"?x.line+0.5:outcome==="lower"?x.line-0.5:outcome==="push"?x.line:undefined,
 officialFinalAt:new Date(Date.parse(x.startAt)+3*3600000).toISOString(),baseline:{higher:0.5,lower:0.5},...extra});
const REV={v1:"bfc753a139e7ba6e",v4:"62d35e5e7dc4b7cc"};
test("slices qualify independently; only archived pregame predictions read back 15+ min before start count",()=>{
 const snaps=[],grades=[];
 for(let d=0;d<12;d++)for(let i=0;i<30;i++){const asOf="2026-12-"+String(10+d).padStart(2,"0")+"T14:00:00Z",start="2026-12-"+String(10+d).padStart(2,"0")+"T23:00:00Z",y=(i%10)<7;
  const id="o"+d+"_"+i;snaps.push({readbackAt:"2026-12-"+String(10+d).padStart(2,"0")+"T15:45:00Z",revisions:REV,rows:[{platform:"PrizePicks",tier:"goblin",sport:"NHL",market:"sog",line:1.5,offerId:id,asOf,startAt:start,pHigher:{v4:0.7,v1:0.5}}]});
  grades.push(gradeFor(snaps.at(-1).rows[0],y?"higher":"lower"));}
 const s=Q.evaluate(snaps,grades),v4=s.find(x=>x.model==="v4"),v1=s.find(x=>x.model==="v1");
 a.equal(v4.modelRevision,REV.v4);a.equal(v4.rows,360);a.equal(v4.slates,12);a.equal(v4.qualified,true);a.equal(v1.qualified,false);
 const late=Q.evaluate(snaps.map(x=>({...x,readbackAt:"2026-12-31T00:00:00Z"})),grades);a.equal(late.length,0);
});

test("slices are keyed by the snapshot's exact revision; missing revisions are rejected; V5 never qualifies unfrozen",()=>{
 const snaps=[],grades=[];
 for(let d=0;d<12;d++)for(let i=0;i<30;i++){const day="2026-12-"+String(10+d).padStart(2,"0"),asOf=day+"T14:00:00Z",id="o"+d+"_"+i;
  const revisions={v4:d<6?"62d35e5e7dc4b7cc":"aaaaaaaaaaaaaaaa"};
  snaps.push({readbackAt:day+"T15:45:00Z",revisions,v5:{revision:"bbbbbbbbbbbbbbbb"},rows:[{platform:"PrizePicks",tier:"goblin",sport:"NHL",market:"sog",line:1.5,offerId:id,asOf,startAt:day+"T23:00:00Z",pHigher:{v4:0.7,v5:0.7,v9:0.7}}]});
  grades.push(gradeFor(snaps.at(-1).rows[0],(i%10)<7?"higher":"lower"));}
 const s=Q.evaluate(snaps,grades),v4=s.filter(x=>x.model==="v4");
 a.equal(v4.length,2);a.ok(v4.every(x=>x.slates===6&&x.qualified===false));
 const v5=s.find(x=>x.model==="v5");a.equal(v5.frozen,false);a.equal(v5.qualified,false);a.equal(v5.slates,12);
 a.equal(s.rejected.noRevision,360);a.equal(s.find(x=>x.model==="v9"),undefined);
});
test("every non-counting prediction is classified by sport/platform/tier; identity must agree",()=>{
 const asOf="2026-12-11T14:00:00Z",start="2026-12-11T23:00:00Z",row=(id,extra={})=>({platform:"PrizePicks",sport:"NHL",tier:"goblin",market:"sog",line:1.5,offerId:id,asOf,startAt:start,pHigher:{v1:0.7},...extra});
 const snaps=[{readbackAt:"2026-12-11T16:00:00Z",revisions:{v1:"bfc753a139e7ba6e"},rows:[row("ok"),row("ok2",{pHigher:{v1:0.3}}),row("miss"),row("pend"),row("void"),row("push",{line:2}),row("nobase"),row("badline"),row("badsport")]},
  {readbackAt:"2026-12-11T22:50:00Z",revisions:{v1:"bfc753a139e7ba6e"},rows:[row("late")]}];
 const G=(id,o,extra={})=>({...gradeFor(row(id),o),...extra});
 const grades=[G("ok","higher"),G("ok2","higher"),G("pend","pending"),G("void","void"),G("push","push",{line:2,actual:2}),G("nobase","higher",{baseline:null}),G("badline","higher",{line:2.5}),G("badsport","higher",{sport:"NFL"}),G("late","higher")];
 const s=Q.evaluate(snaps,grades),b=s.rejected.byGroup["PrizePicks|NHL|goblin"];
 a.deepEqual(b,{decided:2,missingGrade:1,pending:1,void:1,push:1,missingBaseline:1,identityMismatch:2,lateArchive:1});
 const v1=s.find(x=>x.model==="v1");a.equal(v1.rows,2);a.deepEqual(v1.bySide,{higher:{n:1,won:1},lower:{n:1,won:0}});
});
test("baselines and tier rollup are informational: Always-Higher, model and historical hit rates; row-weighted Brier",()=>{
 const rows=[],grades=[];
 for(let i=0;i<10;i++){const id="b"+i,asOf="2026-12-11T14:00:00Z";
  rows.push({platform:"PrizePicks",tier:"goblin",sport:"NHL",market:i<6?"sog":"points",line:1.5,offerId:id,asOf,startAt:"2026-12-11T23:00:00Z",pHigher:{v1:i<7?0.8:0.3}});
  grades.push({...gradeFor(rows.at(-1),i<5?"higher":"lower"),baseline:{higher:0.6,lower:0.4}});}
 const s=Q.evaluate([{readbackAt:"2026-12-11T15:45:00Z",revisions:{v1:"bfc753a139e7ba6e"},rows}],grades);
 const sog=s.find(x=>x.market==="sog");a.equal(sog.alwaysHigherHitRate,0.8333);a.equal(sog.modelHitRate,0.8333);a.equal(sog.historicalHitRate,0.8333);a.equal(sog.meanP,0.8);
 const [r]=Q.rollup(s);a.equal(r.markets,2);a.equal(r.rows,10);a.equal(r.tier,"goblin");a.equal(r.alwaysHigherHitRate,0.5);a.equal(r.modelHitRate,0.8);a.equal(r.historicalHitRate,0.5);
 a.equal(r.brier,Math.round(s.reduce((t,x)=>t+x.brier*x.rows,0)/10*1e4)/1e4);a.equal(r.qualifiedMarkets,0);
});


test("colliding compact grade keys quarantine incompatible identities and terminal outcomes regardless of order",()=>{
 const day="2026-12-11",x={sport:"NHL",platform:"PrizePicks",tier:"standard",market:"sog",line:1.5,offerId:"shared",asOf:day+"T14:00:00Z",startAt:day+"T23:00:00Z",pHigher:{v1:0.7}};
 const s=[{readbackAt:day+"T15:00:00Z",revisions:REV,rows:[x]}],r=gradeFor(x,"higher");
 for(const other of [{...r,eventId:"other"},{...r,market:"points"},gradeFor(x,"lower"),{...r,startAt:day+"T23:30:00Z"}]){
  for(const gs of [[r,other],[other,r]]){
   const q=Q.evaluate(s,gs);a.equal(q.length,0);a.equal(q.rejected.byGroup["PrizePicks|NHL|standard"].gradeConflict,1);
  }
 }
 const ok=Q.evaluate(s,[{...r,outcome:"pending",actual:undefined},r,{...r}]);a.equal(ok[0].rows,1);
});

test("incomplete exact grade identity and invalid terminal value or clock cannot count",()=>{
 const day="2026-12-11",x={sport:"NHL",platform:"PrizePicks",tier:"standard",market:"sog",line:1.5,offerId:"id",asOf:day+"T14:00:00Z",startAt:day+"T23:00:00Z",pHigher:{v1:0.7}};
 const s=[{readbackAt:day+"T15:00:00Z",revisions:REV,rows:[x]}],r=gradeFor(x,"higher");
 for(const [g,reason] of [[{...r,playerId:null},"identityMissing"],[{...r,line:null},"identityMissing"],[{...r,actual:0},"invalidGradeOutcome"],[{...r,officialFinalAt:x.asOf},"invalidGradeClock"]]){
  const q=Q.evaluate(s,[g]);a.equal(q.length,0);a.equal(q.rejected.byGroup["PrizePicks|NHL|standard"][reason],1);
 }
});

test("same Pacific game slate across UTC midnight counts once",()=>{
 const startAt="2026-12-12T04:00:00Z";
 const rows=["2026-12-11T16:00:00Z","2026-12-12T01:00:00Z"].map((asOf,i)=>({sport:"NHL",platform:"PrizePicks",tier:"standard",market:"sog",line:1.5,offerId:"pt"+i,asOf,startAt,pHigher:{v1:.7}}));
 const s=Q.evaluate([{readbackAt:"2026-12-12T01:30:00Z",revisions:REV,rows}],rows.map(x=>gradeFor(x,"higher")));
 a.equal(s[0].rows,2);a.equal(s[0].slates,1);
});

test("paired Standard percentile selections are fixed before grading and count missing, pending, void and unavailable sides separately",()=>{
 const day="2026-12-11",startAt=day+"T23:00:00Z",asOf=day+"T14:00:00Z";
 const rows=Array.from({length:20},(_,i)=>({sport:"NHL",platform:"PrizePicks",tier:"standard",market:"sog",line:1.5,
  offerId:"rank"+i,startAt,asOf,pHigher:{v3:0.99-i*.02,v5:0.01+i*.02}}));
 const snap={readbackAt:day+"T15:00:00Z",revisions:{v3:"aaaaaaaaaaaaaaaa"},v5:{revision:"bbbbbbbbbbbbbbbb"},rows};
 const gs=rows.slice(1).map((x,i)=>gradeFor(x,i===0?"pending":i===1?"void":"higher",i===2?{sides:["Higher"]}:{}));
 const q=Q.pairedStandardBands([snap],gs),g=q.groups[0],v=g.bands.find(x=>x.rankModel==="v3"&&x.topPercent===20);
 a.equal(g.candidates,20);a.equal(v.selected,4);a.equal(v.missingGrade,1);a.equal(v.pending,1);a.equal(v.void,1);
 a.equal(v.sideUnavailable,1);a.equal(v.pairedDecided,0);a.equal(v.metrics,null);
 const a2=Q.pairedStandardBands([snap],rows.map(x=>gradeFor(x,"higher",{baseline:{higher:.6,lower:.4}})));
 const b=a2.groups[0].bands.find(x=>x.rankModel==="v3"&&x.topPercent===20);
 a.equal(b.selected,4);a.equal(b.pairedDecided,4);a.equal(b.metrics.v3.hitRate,1);a.equal(b.metrics.v5.hitRate,0);a.equal(b.metrics.alwaysHigher.hitRate,1);
 a.equal(b.bySide.higher.decided,4);a.equal(b.bySide.lower.decided,0);
 a.equal(b.bySide.higher.metrics.v5.hitRate,0);a.equal(b.bySide.higher.metrics.historical.hitRate,1);
 a.equal(JSON.stringify(a2).includes("rank0"),false);
});

test("paired Standard bands keep earliest timely appearance, separate exact revision and original platform, and exclude secondary thresholds and Demons",()=>{
 const day="2026-12-11",x={sport:"NBA",platform:"Underdog",tier:"standard",market:"points",line:15.5,
  offerId:"original",startAt:day+"T23:00:00Z",asOf:day+"T14:00:00Z",pHigher:{v3:.8,v5:.7}};
 const a1={readbackAt:day+"T15:00:00Z",revisions:{v3:"aaaaaaaaaaaaaaaa"},v5:{revision:"bbbbbbbbbbbbbbbb"},rows:[x]};
 const later={...x,asOf:day+"T16:00:00Z",pHigher:{v3:.1,v5:.1}};
 const alt={...x,offerId:"alt",tier:"demon"},secondary={...x,offerId:"secondary",secondarySource:true};
 const a2={...a1,readbackAt:day+"T17:00:00Z",rows:[later,alt,secondary]};
 const q=Q.pairedStandardBands([a2,a1,{...a1,readbackAt:day+"T22:55:00Z"},{...a1,v5:{revision:"cccccccccccccccc"}}],
  [gradeFor(x,"higher",{baseline:{higher:.6,lower:.4}}),gradeFor(later,"lower",{baseline:{higher:.6,lower:.4}})]);
 a.equal(q.groups.length,2);a.ok(q.groups.every(g=>g.candidates===1));
 a.ok(q.groups.every(g=>g.bands.find(b=>b.rankModel==="v3"&&b.topPercent===100).metrics.v3.hitRate===1));
});

test("conflicting frozen probabilities for one exact revision are excluded; development rescores use earliest readback rather than iteration order",()=>{
 const day="2026-12-11",x={sport:"NHL",platform:"PrizePicks",tier:"standard",market:"sog",line:1.5,offerId:"id",asOf:day+"T14:00:00Z",startAt:day+"T23:00:00Z",pHigher:{v1:.7,v5:.7}};
 const s={readbackAt:day+"T15:00:00Z",revisions:REV,v5:{revision:"bbbbbbbbbbbbbbbb"},rows:[x]};
 const later={...s,readbackAt:day+"T16:00:00Z",rows:[{...x,pHigher:{v1:.3,v5:.3}}]};
 const q=Q.evaluate([later,s],[gradeFor(x,"higher")]);
 a.equal(q.find(v=>v.model==="v1"),undefined);
 a.equal(q.rejected.conflictingForecasts,1);
 a.equal(q.find(v=>v.model==="v5").meanP,.7);
});


test("independent confidence calibration uses exact-tier rows, prior known finals and chronological held-out slates",()=>{
 const C=require("../src/model-independent-calibration.cjs"),rs=[];
 const base=Date.parse("2026-10-01T12:00:00Z"),day=86400000;
 for(let i=0;i<30;i++)for(let j=0;j<30;j++){
  const asOf=base+i*day,game="g"+i+"-"+Math.floor(j/10),key=game+"-"+j;
  rs.push({p:j%2?.8:.2,h:.5,y:j%3?1:0,asOf,readback:asOf+60000,start:asOf+6*3600000,final:asOf+10*3600000,slate:new Date(asOf).toISOString().slice(0,10),game,key,sides:["Higher","Lower"]});
 }
 // One earlier game's result arrives only after the first held-out quote.
 rs[0].final=base+20*day+3600000;
 const now=base+31*day,r=C.evaluate(rs,{asOf:now});
 a.equal(r.available.rows,900);a.equal(r.heldOut.rows,300);a.equal(r.heldOut.slates,10);
 a.equal(r.fitSlates[0].training.rows,599);a.equal(r.fitSlates[0].training.slates,20);
 a.equal(r.comparison.againstRaw.decisionCount,300);
 a.equal(r.calibratedProbabilityApproved,false);a.equal(r.prospectiveFit.approved,false);
 a.equal(C.evaluate(rs.slice(0,300),{asOf:now}).prospectiveFit,null);
 const later={...rs[1],asOf:rs[1].asOf+120000,readback:rs[1].readback+120000,p:.99};
 a.equal(C.dedup([...rs,later]).length,900);
 a.equal(C.dedup([...rs,later]).find(x=>x.key===later.key).p,rs[1].p);
 const late={...rs[2],readback:rs[2].start-300000};a.equal(C.dedup([late]).length,0);
});

test("each slice shows how much of its lean was actually offered; the gate itself does not change",()=>{
 const make=sides=>{const snaps=[],grades=[];
  for(let d=0;d<12;d++)for(let i=0;i<30;i++){const day="2026-12-"+String(10+d).padStart(2,"0"),x={platform:"PrizePicks",tier:"demon",sport:"NHL",market:"points",line:1.5,offerId:"o"+d+"_"+i,asOf:day+"T14:00:00Z",startAt:day+"T23:00:00Z",pHigher:{v4:i<3?.6:.2}};
   snaps.push({readbackAt:day+"T15:45:00Z",revisions:REV,rows:[x]});grades.push(gradeFor(x,i%5===0?"higher":"lower",{sides}));}
  return Q.evaluate(snaps,grades).find(s=>s.model==="v4");};
 const moreOnly=make(["Higher"]),both=make(["Higher","Lower"]),none=make(null);
 // 3 Higher leans a day are offered (the first one wins); the 27 Lower leans are not.
 a.deepEqual(moreOnly.offeredLean,{rows:36,slates:12,won:12,hitRate:.3333,higherRows:36,alwaysHigherHitRate:.3333});
 a.equal(both.offeredLean.rows,360);a.equal(both.offeredLean.hitRate,both.modelHitRate);
 a.deepEqual(none.offeredLean,{rows:0,slates:0,won:0,hitRate:null,higherRows:0,alwaysHigherHitRate:null});
 for(const s of [moreOnly,none])a.deepEqual([s.rows,s.brier,s.qualified,s.modelHitRate],[both.rows,both.brier,both.qualified,both.modelHitRate]);
});

test("a slice can pass the gate and still be no better than a 50% forecast; the comparison is reported, not gated",()=>{
 const make=(p,h)=>{const snaps=[],grades=[];
  for(let d=0;d<12;d++)for(let i=0;i<30;i++){const day="2026-12-"+String(10+d).padStart(2,"0"),x={platform:"Underdog",tier:"standard",sport:"NBA",market:"pra",line:20.5,offerId:"o"+d+"_"+i,asOf:day+"T14:00:00Z",startAt:day+"T23:00:00Z",pHigher:{v4:p(i)}};
   snaps.push({readbackAt:day+"T15:45:00Z",revisions:REV,rows:[x]});grades.push(gradeFor(x,i%2?"higher":"lower",{baseline:{higher:h(i),lower:1-h(i)}}));}
  return Q.evaluate(snaps,grades).find(s=>s.model==="v4");};
 // Outcomes split 50/50. A flat .48 beats a poor historical rate of .2 but not a coin flip.
 const weak=make(()=>.48,()=>.2);
 a.equal(weak.qualified,true);a.equal(weak.beatsNeutral,false);a.deepEqual(weak.brierDiffVsNeutral,{mean:.0004,ci95:[.0004,.0004]});
 const strong=make(i=>i%2?.97:.03,()=>.2);
 a.equal(strong.qualified,true);a.equal(strong.beatsNeutral,true);a.ok(strong.brierDiffVsNeutral.ci95[1]<0);
 // Better than a coin flip but not than the historical rate: the gate still rejects it.
 const behind=make(i=>i%2?.97:.03,i=>i%2?.99:.01);
 a.equal(behind.qualified,false);a.equal(behind.beatsNeutral,true);
});

test("a slice that reaches ten slates mid-slate is marked; the gate itself does not change",()=>{
 // Nine finished slates of 40 offers, then a tenth with one finished game (5 offers) and 35 offers without a result.
 const make=(open,now="2026-12-20T02:00:00Z")=>{const snaps=[],grades=[];
  for(let d=0;d<10;d++)for(let i=0;i<40;i++){const day="2026-12-"+String(10+d).padStart(2,"0"),x={platform:"PrizePicks",tier:"goblin",sport:"NBA",market:"points",line:20.5,offerId:"o"+d+"_"+i,asOf:day+"T14:00:00Z",startAt:day+"T23:00:00Z",pHigher:{v4:i%2?.97:.03,v5:.5}};
   snaps.push({readbackAt:day+"T15:45:00Z",revisions:REV,v5:{revision:"b".repeat(16)},rows:[x]});
   const left=d===9&&i>=5;if(left&&open==="missing")continue;
   grades.push(gradeFor(x,left?open:i%2?"higher":"lower"));}
  // An ungraded offer in another market on an earlier slate never holds this market open.
  snaps.push({readbackAt:"2026-12-18T15:45:00Z",revisions:REV,rows:[{platform:"PrizePicks",tier:"goblin",sport:"NBA",market:"assists",line:4.5,offerId:"other",asOf:"2026-12-18T14:00:00Z",startAt:"2026-12-18T23:00:00Z",pHigher:{v4:.6}}]});
  return Q.evaluate(snaps,grades,{now:Date.parse(now)});};
 const pick=(s,model="v4")=>s.find(x=>x.model===model);
 for(const open of ["pending","missing"]){const s=pick(make(open));
  a.deepEqual([s.slates,s.rows,s.qualified],[10,365,true]);a.deepEqual([s.settledSlates,s.settledRows,s.qualifiedOnSettledSlates],[9,360,false]);}
 // Results that never arrive stop holding the slate open three days after the start; voids never do.
 for(const s of [pick(make("pending","2026-12-23T02:00:00Z")),pick(make("void"))])
  a.deepEqual([s.slates,s.settledSlates,s.qualified,s.qualifiedOnSettledSlates],[10,10,true,true]);
 a.equal(pick(make("pending"),"v5").qualifiedOnSettledSlates,null);
});

test("shared exact calibration evidence preserves each model probability and offered-side results",()=>{
 const day=86400000,base=Date.parse("2026-09-01T14:00:00Z"),snapshots=[],grades=[];
 const revisions={v1:"1111111111111111",v2:"2222222222222222",v3:"3333333333333333",v4:"4444444444444444"};
 for(let d=0;d<32;d++){
  const at=base+d*day,asOf=new Date(at).toISOString(),startAt=new Date(at+6*3600000).toISOString(),rows=[];
  for(let i=0;i<30;i++){
   const x={platform:"PrizePicks",sport:"NHL",market:"sog",tier:"goblin",period:"full_game",line:1.5,offerId:d+"_"+i,asOf,startAt,pHigher:{v1:.72,v2:.28,v3:i%2?.8:.2,v4:.51,v5:.65}};
   rows.push(x);grades.push(gradeFor(x,i%3?"higher":"lower",{eventId:d+"_"+Math.floor(i/10),sides:i%2?["Higher"]:["Lower"],baseline:{higher:.4,lower:.6}}));
  }
  snapshots.push({readbackAt:new Date(at+60000).toISOString(),revisions,v5:{revision:"5555555555555555"},rows});
 }
 const now=base+33*day,mixed=Q.evaluate(snapshots,grades,{now});
 a.equal(mixed.length,5);
 for(const model of ["v1","v2","v3","v4","v5"]){
  const individual=Q.evaluate(snapshots.map(s=>({...s,rows:s.rows.map(x=>({...x,pHigher:{[model]:x.pHigher[model]}}))})),grades,{now});
  const actual=mixed.find(x=>x.model===model);
  a.deepEqual(actual,individual[0]);
  a.equal(actual.independentCalibration.available.rows,960);
  a.ok(actual.independentCalibration.heldOut.rows>=300);
 }
 a.notDeepEqual(mixed.find(x=>x.model==="v1").independentCalibration,mixed.find(x=>x.model==="v2").independentCalibration);
});
test("Underdog slices show the hit rate with its stated payout; Goblin and Demon payouts stay unknown; the gate does not change",()=>{
 const make=(platform,tier,offer)=>{const snaps=[],grades=[];
  for(let d=0;d<12;d++)for(let i=0;i<30;i++){const day="2026-12-"+String(10+d).padStart(2,"0"),x={platform,tier,sport:"NHL",market:"assists",line:.5,offerId:"o"+d+"_"+i,asOf:day+"T14:00:00Z",startAt:day+"T23:00:00Z",pHigher:{v4:i<10?.6:.3}};
   snaps.push({readbackAt:day+"T15:45:00Z",revisions:REV,rows:[x]});grades.push(gradeFor(x,i%5===0?"higher":"lower",offer(i)));}
  return Q.evaluate(snaps,grades).find(s=>s.model==="v4");};
 const sel=(higher,lower)=>({nativeOffer:{selections:[{id:"a",side:"higher",payoutMultiplier:higher},{id:"b",side:"lower",payoutMultiplier:lower}]}});
 // A day: 10 Higher leans at 1.5x (2 win), 20 Lower leans at 0.75x (16 win).
 const priced=make("Underdog","native_variant",()=>sel(1.5,.75)),p=priced.offeredPayout;
 a.deepEqual({...p,ci95:undefined},{status:"stated",rows:360,unpriced:0,hitRate:.6,meanMultiplier:1,payoutAdjusted:.5,ci95:undefined});
 a.deepEqual(p.ci95,[.5,.5]);a.equal(p.hitRate,priced.offeredLean.hitRate);
 // The price belongs to the leaned side. An offer without a valid price is counted, never assumed to pay 1x.
 const partial=make("Underdog","native_variant",i=>i<10?{}:i<20?sel(1.5,0):sel(1.5,.75)).offeredPayout;
 a.deepEqual([partial.rows,partial.unpriced,partial.meanMultiplier,partial.ci95],[120,240,.75,null]);
 a.deepEqual(make("Underdog","native_variant",()=>({})).offeredPayout,{status:"unavailable",unpriced:360});
 a.deepEqual(make("PrizePicks","goblin",()=>({})).offeredPayout,{status:"unknown"});
 a.equal(make("PrizePicks","standard",()=>({})).offeredPayout,null);
 const {offeredPayout:_,...rest}=priced,{offeredPayout:__,...bare}=make("Underdog","native_variant",()=>({}));a.deepEqual(rest,bare);
});
