"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const Q=require("../src/model-qualification.cjs"),{audit}=require("../src/offered-side-tier-audit.cjs");
const REV={v1:"1".repeat(16),v2:"2".repeat(16),v3:"3".repeat(16),v4:"4".repeat(16)};
const day="2026-12-20",asOf=day+"T14:00:00Z",startAt=day+"T23:00:00Z";
const offer=(offerId,extra={})=>({platform:"PrizePicks",sport:"NHL",market:"ppp",tier:"demon",line:.5,offerId,asOf,startAt,
 offeredSides:["Higher","Lower"],offeredSideTiers:{Higher:"demon",Lower:"goblin"},pHigher:{v1:.3,v2:.2,v3:.4,v4:.6},...extra});
const graded=(x,outcome,extra={})=>({platform:x.platform,sport:x.sport,market:x.market,line:x.line,offerId:x.offerId,asOf:x.asOf,startAt:x.startAt,tier:x.tier,
 eventId:"game-1",playerId:"p-"+x.offerId,period:"full_game",sides:x.offeredSides??["Higher","Lower"],sideTiers:x.offeredSideTiers??{Higher:"demon",Lower:"goblin"},
 outcome,actual:outcome==="higher"?1:outcome==="lower"?0:undefined,officialFinalAt:day+"T23:59:00Z",baseline:{higher:.4,lower:.6},...extra});
const snap=(rows,readbackAt=day+"T15:00:00Z")=>({readbackAt,revisions:REV,rows});
const find=(r,tier,side)=>r.groups.find(g=>g.tier===tier&&g.side===side);

test("the Lower side of a Demon-labelled offer counts as Goblin here, while the qualification slices stay as they were",()=>{
 const x=offer("a"),snaps=[snap([x])],gs=[graded(x,"lower")],before=JSON.stringify([snaps,gs]);
 const slices=Q.evaluate(snaps,gs);
 a.ok(slices.every(s=>s.tier==="demon"));a.equal(slices.find(s=>s.model==="v2").offeredLean.rows,0);
 const r=audit(snaps,gs),g=find(r,"goblin","lower"),d=find(r,"demon","higher");
 a.equal(r.groups.length,2);a.deepEqual(g.boardTiers,{demon:1});
 a.deepEqual([g.decided,g.won,g.metrics.v2.meanProbability,g.metrics.v2.pickedHits],[1,1,.8,1]);
 a.deepEqual([d.decided,d.won,d.metrics.v2.picked],[1,0,0]);
 a.equal(g.metrics.historical.brier,.16);a.equal(g.metrics.v2.brier,.04);a.equal(g.metrics.v2.brierDiffVsHistorical,null);
 a.equal(JSON.stringify([snaps,gs]),before);a.deepEqual(Q.evaluate(snaps,gs),slices);
});
test("two sides of one offer stay one offer and one game",()=>{
 const xs=[offer("a"),offer("b")],r=audit([snap(xs)],xs.map(x=>graded(x,"lower")));
 a.deepEqual(r.totals,{offers:2,offersWithSideEvidence:2,frozenOfferOnly:0,offerSides:4,decidedOffers:2,decidedOfferSides:4,decidedGames:1});
 a.equal(find(r,"goblin","lower").games,1);
});
test("Lower-only and Higher-only offers create only the side that was offered",()=>{
 const low=offer("low",{offeredSides:["Lower"],offeredSideTiers:{Lower:"goblin"}}),high=offer("high",{tier:"goblin",offeredSides:["Higher"],offeredSideTiers:{Higher:"goblin"}});
 const r=audit([snap([low,high])],[graded(low,"lower"),graded(high,"higher",{sideTiers:undefined})]);
 a.deepEqual(r.groups.map(g=>[g.tier,g.side,g.decided]).sort(),[["goblin","higher",1],["goblin","lower",1]]);
});
test("missing, assumed or conflicting side metadata is excluded with its own reason",()=>{
 const legacy=offer("legacy",{offeredSides:undefined,offeredSideTiers:undefined}),flipped=offer("flipped",{offeredSideTiers:{Higher:"goblin",Lower:"demon"}});
 const noTier=offer("noTier",{offeredSideTiers:{Higher:"demon"}}),sides=offer("sides"),tierless=offer("tierless",{offeredSideTiers:{Higher:"demon",Lower:"demon"}}),differs=offer("differs");
 const r=audit([snap([legacy,flipped,noTier,sides,tierless,differs])],[graded(legacy,"lower",{sideTiers:undefined}),graded(flipped,"lower"),graded(noTier,"lower"),
  graded(sides,"lower",{sides:["Higher"]}),graded(tierless,"lower",{sideTiers:undefined}),graded(differs,"lower",{sideTiers:{Higher:"demon",Lower:"demon"}})]);
 a.equal(r.groups.length,0);
 a.deepEqual(r.excluded,{snapshotSideTierInvalid:2,gradeSidesMismatch:1,gradeLowerTierMissing:2,gradeSideTierMismatch:1});
});
test("a snapshot that did not archive sides counts apart, and only from the frozen offer's explicit side tiers",()=>{
 const bare={offeredSides:undefined,offeredSideTiers:undefined},old=offer("old",bare),ungraded=offer("ungraded",bare),wrong=offer("wrong",bare),now=offer("now");
 const r=audit([snap([old,ungraded,wrong,now])],[graded(old,"lower"),graded(wrong,"lower",{sideTiers:{Higher:"goblin",Lower:"demon"}}),graded(now,"lower")]);
 a.deepEqual(r.groups.map(g=>[g.tier,g.side,g.evidence,g.decided]).sort(),[["demon","higher","frozen_offer_only",1],["demon","higher","snapshot_and_grade",1],["goblin","lower","frozen_offer_only",1],["goblin","lower","snapshot_and_grade",1]]);
 a.equal(r.totals.frozenOfferOnly,1);a.deepEqual(r.excluded,{sidesNotArchived_missingGrade:1,gradeSideTierMismatch:1});
});
test("only the earliest timely appearance counts; late, ungraded and pending rows are never results",()=>{
 const x=offer("a"),again=offer("a",{asOf:day+"T17:00:00Z",pHigher:{v1:.9,v2:.9,v3:.9,v4:.9}}),late=offer("late"),none=offer("none"),pend=offer("pend");
 const r=audit([snap([again],day+"T18:00:00Z"),snap([x,none,pend]),snap([late],day+"T22:50:00Z")],[graded(x,"lower"),graded(again,"lower"),graded(late,"lower"),graded(pend,"pending")]);
 const g=find(r,"goblin","lower");
 a.deepEqual([g.offerSides,g.decided,g.undecided],[3,1,{missingGrade:1,pending:1}]);
 a.equal(g.metrics.v1.meanProbability,.7);a.deepEqual(r.excluded,{lateArchive:1});
});
test("a frozen probability that changed at one offer clock is excluded in either order",()=>{
 const x=offer("a"),y=offer("a",{pHigher:{...x.pHigher,v3:.45}}),s=[snap([x]),snap([y],day+"T16:00:00Z")];
 for(const snaps of [s,[...s].reverse()]){const r=audit(snaps,[graded(x,"lower")]);a.equal(r.groups.length,0);a.deepEqual(r.excluded,{forecastConflict:1});}
});
test("Standard, Underdog, secondary thresholds and near-game rescores stay out; nothing identifying is published",()=>{
 const xs=[offer("s",{tier:"standard"}),offer("u",{platform:"Underdog"}),offer("o",{secondarySource:true}),offer("r",{pHigher:{v5_pregame:.4}})];
 const r=audit([snap(xs)],xs.map(x=>graded(x,"lower")));a.equal(r.groups.length,0);a.deepEqual(r.excluded,{});
 const x=offer("secret-offer");a.doesNotMatch(JSON.stringify(audit([snap([x])],[graded(x,"lower")])),/secret|game-1|"(playerId|eventId|offerId|player)"/);
});
test("the interval appears only at the existing sample minimum and a failure never costs the report",()=>{
 const rows=[],gs=[];for(let d=0;d<10;d++)for(let i=0;i<30;i++){const dd="2026-12-"+(10+d),x=offer(d+"_"+i,{asOf:dd+"T14:00:00Z",startAt:dd+"T23:00:00Z"});rows.push(snap([x],dd+"T15:00:00Z"));gs.push(graded(x,i%10<8?"lower":"higher",{officialFinalAt:dd+"T23:59:00Z",eventId:"g"+d}));}
 const g=find(audit(rows,gs),"goblin","lower");a.deepEqual([g.decided,g.slates,g.sideHitRate],[300,10,.8]);a.ok(g.metrics.v2.brierDiffVsHistorical.ci95[1]<0);
 a.equal(find(audit(rows.slice(30),gs),"goblin","lower").metrics.v2.brierDiffVsHistorical,null);
 const {offeredSideAudit}=require("../scripts/report-model-qualification.cjs");
 a.equal(offeredSideAudit([],[],{available:()=>1e8,collect:()=>{}}).status,"skipped_insufficient_heap");
 a.equal(offeredSideAudit([],[],{available:()=>2e9,audit:()=>{throw Error("x");}}).status,"offered_side_audit_failed");
 a.equal(offeredSideAudit(rows,gs,{available:()=>2e9}).status,"complete");
});
