"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),V=require("../scripts/v5-role-workload-pregame.cjs");
const now="2026-12-20T22:00:00Z",start="2026-12-21T00:00:00Z",row={platform:"PrizePicks",offerId:"fixture",asOf:"2026-12-20T14:00:00Z",sport:"NBA",market:"points",tier:"standard",line:10.5,startAt:start,pHigher:{v5_pregame:.6}};
const doc={kind:"restricted_v5_pregame_rescore_v1",clock:"2026-12-20T21:30:00Z",completedAt:"2026-12-20T21:35:00Z",readbackAt:"2026-12-20T21:36:00Z",revisions:{v5_pregame:"a".repeat(16)},rows:[row]};
test("select only genuine prior immutable V5 parent probabilities in horizon",()=>{
 a.equal(V.latestParents([doc],now).length,1);
 for(const d of [{...doc,readbackAt:"2026-12-20T22:05:00Z"},{...doc,kind:"wrong"},{...doc,revisions:{}},{...doc,rows:[{...row,pHigher:{v5:.6}}]}])a.equal(V.latestParents([d],now).length,0);
 a.equal(V.latestParents([doc,{...doc,rows:[{...row,pHigher:{v5_pregame:.4}}]}],now).length,0);
});
test("exact freeze identity rejects conflicting player or event",()=>{
 const good={...row,playerId:"one",eventId:"event",team:"A",opponent:"B"};
 a.equal([...V.uniqueOffers([good,{...good}]).values()][0].playerId,"one");
 a.equal([...V.uniqueOffers([good,{...good,playerId:"two"}]).values()][0],null);
});
test("conditional higher probability changes ONLY when source-verified contrast actually changes the neutral estimate",()=>{
 const mass=p=>({higher:p,lower:1-p,tie:0}),ctx={status:"scored",neutralWorkloadDistribution:mass(.4),components:[{kind:"injury",probability:mass(.6)}]};
 const result=V.adjustment(.55,ctx,null);a.ok(Math.abs(result.result-.65)<1e-12);
 a.equal(V.adjustment(.55,null,null).status,"no_supported_context");
 a.equal(V.adjustment(.55,{...ctx,components:[{kind:"injury",probability:mass(.4)}]},null).result,.55);
 a.equal(V.adjustment(.55,{status:"withheld_player_availability"},null).status,"availability_hold");
});
test("listed rank alone is not a multiplier, and explicit adverse status holds",()=>{
 const mass=p=>({higher:p,lower:1-p,tie:0}),d={depth:{status:"verified_listed_role",rank:2},candidate:{status:"depth_and_workload_research_only",baseline:mass(.5),context:mass(.4)},availability:{status:null,availabilityRisk:true}};
 a.equal(V.adjustment(.6,null,d).status,"scored");a.ok(Math.abs(V.adjustment(.6,null,d).result-.55)<1e-12);
 a.equal(V.adjustment(.6,null,{...d,availability:{status:"out"}}).status,"availability_hold");
 a.equal(V.adjustment(.6,null,{depth:{status:"verified_listed_role",rank:2}}).status,"no_supported_context");
});

test("role parent offer observation must precede the parent forecast and conflicting tied revisions never select one arbitrarily",()=>{
 for(const asOf of ["2026-12-20T21:31:00Z",undefined,"not-a-clock"]){a.equal(V.latestParents([{...doc,rows:[{...row,asOf}]}],now).length,0);}
 a.equal(V.latestParents([{...doc,rows:[{...row,asOf:doc.clock}]}],now).length,1);
 a.equal(V.latestParents([doc,{...doc,revisions:{v5_pregame:"b".repeat(16)}}],now).length,0);
 a.equal(V.latestParents([doc,{...doc,clock:"2026-12-20T21:31:00Z"}],now).length,0);
 a.equal(V.latestParents([{...doc,key:"source-a"},{...doc,key:"source-b"}],now).length,0);
 a.equal(V.latestParents([doc,{...doc},doc],now).length,1);
 a.equal(V.latestParents([doc,{...doc,revisions:{v5_pregame:"b".repeat(16)}},doc],now).length,0);
 const newer={...doc,readbackAt:"2026-12-20T21:37:00Z",revisions:{v5_pregame:"b".repeat(16)}};
 a.equal(V.latestParents([doc,newer],now)[0].doc.revisions.v5_pregame,"b".repeat(16));
});
