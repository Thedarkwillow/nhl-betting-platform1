"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),P=require("../src/v1-v5-paired-research.cjs");
const asOf="2026-12-20T21:00:00Z",startAt="2026-12-20T23:00:00Z",readbackAt="2026-12-20T21:02:00Z",rev="a".repeat(16);
const x={platform:"PrizePicks",sport:"NBA",tier:"standard",market:"points",offerId:"1",asOf,startAt,line:12.5,pHigher:{v1:.51,v2:.52,v3:.49,v4:.6,v5:.65}};
const s={readbackAt,revisions:{v1:rev,v2:rev,v3:rev,v4:rev},v5:{revision:rev},rows:[x]};
const g={...x,playerId:"1",eventId:"2",period:"full",actual:14,outcome:"higher",officialFinalAt:"2026-12-21T02:00:00Z",baseline:{higher:.5,lower:.5},sides:["Higher","Lower"]};
test("common cohort uses identical decisions and all exact revision labels",()=>{const r=P.audit([s,s],[g]);a.equal(r.groups.length,1);const q=r.groups[0];a.equal(q.decided,1);a.equal(q.candidates,1);a.equal(q.commonOfferedSideDecisions,1);a.equal(q.allDecisionProbability.v3.hitRate,0);a.equal(q.allDecisionProbability.v5.brier,.1225);a.equal(r.modelApproved,false);});
test("missing model, conflicting frozen score even from partial snapshot, invalid grade, later clocks and unoffered sides are held",()=>{const partial={...s,rows:[{...x,pHigher:{v1:.55}}]};a.equal(P.audit([s,partial],[g]).groups[0].decided,0);a.equal(P.audit([partial],[g]).groups.length,0);a.equal(P.audit([s],[{...g,actual:2}]).groups[0].decided,0);a.equal(P.audit([{...s,readbackAt:startAt}],[g]).groups.length,0);a.equal(P.audit([s],[{...g,sides:["Higher"]}]).groups[0].commonOfferedSideDecisions,0);});
test("exact V5 revisions are never pooled and later original clocks do not replace earliest",()=>{const r=P.audit([s,{...s,v5:{revision:"b".repeat(16)}},{...s,readbackAt:"2026-12-20T22:02:00Z",rows:[{...x,asOf:"2026-12-20T22:00:00Z"}]}],[g]);a.equal(r.groups.length,2);a.ok(r.groups.every(q=>q.decided===1));});


test("same-clock explicit event, player and period conflicts cannot be hidden by identical frozen probabilities or partial snapshots",()=>{
 const exact={...x,playerId:"1",eventId:"2",period:"full"};
 for(const bad of [{playerId:"999"},{eventId:"999"},{period:"q1"}]){
  const second={...s,rows:[{...exact,...bad,pHigher:{v1:.51}}]};
  const q=P.audit([{...s,rows:[exact]},second],[g]);
  a.equal(q.groups[0].decided,0);a.equal(q.rejected.identityConflict,1);
  // Source order does not change the quarantine result.
  a.equal(P.audit([second,{...s,rows:[exact]}],[g]).groups[0].decided,0);
 }
});

test("explicit same-clock identity evidence binds a legacy row to its exact grade; absent fields alone remain compatible",()=>{
 const explicit={...s,rows:[{...x,playerId:"1",eventId:"2",period:"full",pHigher:{v1:.51}}]};
 a.equal(P.audit([s,explicit],[g]).groups[0].decided,1);
 const conflicting={...explicit,rows:[{...explicit.rows[0],playerId:"999"}]};
 const q=P.audit([s,conflicting],[g]);a.equal(q.groups[0].decided,0);a.equal(q.groups[0].reasons.identityMismatch,1);
 const otherClock={...conflicting,readbackAt:"2026-12-20T22:02:00Z",rows:[{...conflicting.rows[0],asOf:"2026-12-20T22:00:00Z"}]};
 a.equal(P.audit([s,otherClock],[g]).groups[0].decided,1);
});

test("forecast quarantine attributes actual reused-clock probability, metadata and same-readback conflicts without counting a candidate twice",()=>{
 const partial={...s,rows:[{...x,pHigher:{v1:.55,v2:.52}}]};
 const metadata={...s,rows:[{...x,line:13.5,pHigher:{v2:.52}}]};
 const sameReadback={...s,rows:[{...x,pHigher:{...x.pHigher,v5:.72}}]};
 for(const snapshots of [[s,partial,metadata,sameReadback],[sameReadback,metadata,partial,s]]){
  const q=P.audit(snapshots,[g]);
  a.equal(q.rejected.forecastConflict,1);
  a.equal(q.groups[0].decided,0);
  a.deepEqual(q.forecastConflictDetails,{frozenProbability:{v1:1},frozenMetadata:{v2:1},sameReadbackProbability:{v5:1},sameClockMetadata:0});
  a.deepEqual(q.groups[0].forecastConflictDetails,q.forecastConflictDetails);
 }
});

test("separate V5 readback clocks retain the original earliest score without reporting a forecast conflict",()=>{
 const later={...s,readbackAt:"2026-12-20T21:03:00Z",rows:[{...x,pHigher:{...x.pHigher,v5:.72}}]};
 for(const snapshots of [[s,later],[later,s]]){
  const q=P.audit(snapshots,[g]);
  a.equal(q.groups[0].decided,1);a.equal(q.groups[0].allDecisionProbability.v5.brier,.1225);
  a.equal(q.rejected.forecastConflict,0);
  a.deepEqual(q.forecastConflictDetails,{frozenProbability:{},frozenMetadata:{},sameReadbackProbability:{},sameClockMetadata:0});
 }
});
test("explicit identity conflict stays the first quarantine reason even if the frozen probability differs",()=>{
 const exact={...x,playerId:"1",eventId:"2",period:"full"};
 const other={...s,rows:[{...exact,playerId:"999",pHigher:{v1:.6}}]};
 const q=P.audit([{...s,rows:[exact]},other],[g]);
 a.equal(q.rejected.identityConflict,1);a.equal(q.rejected.forecastConflict,0);a.deepEqual(q.forecastConflictDetails.frozenProbability,{});
});
