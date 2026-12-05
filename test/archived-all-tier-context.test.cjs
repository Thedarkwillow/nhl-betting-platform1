"use strict";
const test=require("node:test"),a=require("node:assert/strict");
const {attach,rankShadow}=require("../scripts/archived-all-tier-context.cjs");
const {candidate,historyIndex,ARCHIVED_REV}=require("../src/model-parity-context.cjs");
const at="2026-12-05T17:00:00Z",startAt="2026-12-06T18:00:00Z",digest="a".repeat(64);
const base={sport:"NFL",market:"rushing_yards",playerId:"p",eventId:"future",team:"WAS",opponent:"TEN",period:"full_game",line:20.5,startAt,estimatedOutcomeMass:{higher:.5,lower:.5,tie:0}};
const hist=Array.from({length:35},(_,i)=>({sport:"NFL",market:"rushing_yards",playerId:"p",eventId:"g"+i,officialFinal:true,value:i<7?30:10,opponent:i<7?"TEN":"NYG",startAt:new Date(Date.parse(at)-(i+1)*86400000).toISOString(),availableAt:new Date(Date.parse(at)-(i+1)*86400000+3600000).toISOString(),workload:{unit:"carries",value:i<5?14:10}}));
const board={sport:"NFL",date:"2026-12-05",observedAt:at};
const specialist={revision:"verified_team_workload_matchup_shadow_v1",packet:digest,researchOnly:true,approved:false,knownThrough:at,probability:{higher:.9,lower:.1,tie:0}};
test("all tiers get separate as-of context estimates; original mass and frozen API unchanged",async()=>{
 const offers=["standard","goblin","demon","native_variant"].map((tier,i)=>({...base,tier,offerId:String(i)}));
 const counts=await attach({},board,offers,[],hist,{prepareContext:async()=>({history:hist,teamMatchupShadow:()=>specialist})});
 a.equal(counts.eligible,4);a.equal(counts.features.teamMatchupShadow,4);a.equal(counts.features.headToHead,4);
 for(const o of offers){a.equal(o.archivedContextShadow.revision,ARCHIVED_REV);a.ok(o.archivedContextShadow.probability.higher>.5);a.deepEqual(o.estimatedOutcomeMass,base.estimatedOutcomeMass);a.equal(o.archivedContextShadow.prospectiveFreeze,false);}
 a.equal(candidate({...base,tier:"goblin",asOf:at,probability:base.estimatedOutcomeMass},historyIndex(hist,at),at),null);
});
test("late evidence excluded, verified out withheld, candidate ranks do not overwrite incumbent",async()=>{
 const rows=[{...base,tier:"goblin",offerId:"a",side:"Higher",rawOutcomeMass:.5},{...base,tier:"goblin",offerId:"b",side:"Higher",rawOutcomeMass:.5}];
 const counts=await attach({},board,rows,[],hist,{prepareContext:async()=>({history:hist,teamMatchupShadow:()=>({...specialist,knownThrough:"2026-12-05T18:00:00Z"}),availability:o=>o.offerId==="b"?{status:"out",reportedAt:at,receiptDigest:digest}:null})});
 a.equal(counts.eligible,1);a.equal(counts.withheld,1);a.equal(counts.features.teamMatchupShadow,undefined);
 rankShadow(rows);a.equal(rows[0].archivedContextRankWithinTier,1);a.equal(rows[1].archivedContextRankWithinTier,undefined);a.equal(rows[0].rawOutcomeMass,.5);
});
test("empty archive and unavailable adapters remain explicit",async()=>{
 a.equal((await attach({},board,[],[],hist)).eligible,0);
 const o={...base,tier:"standard"};const c=await attach({},board,[o],[],hist,{prepareContext:async()=>{throw Error("missing");}});
 a.equal(c.unavailable,1);a.equal(o.archivedContextShadow,undefined);
});
