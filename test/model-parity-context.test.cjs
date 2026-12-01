"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {candidate,historyIndex,evaluate,REV}=require("../src/model-parity-context.cjs");
const at="2026-11-29T17:00:00Z",asOf="2026-11-29T17:01:00Z",startAt="2026-11-29T23:00:00Z",hash="a".repeat(64);
const o={sport:"NBA",market:"points",playerId:"p",eventId:"future",opponent:"BOS",period:"full_game",tier:"standard",line:20.5,asOf,startAt,probability:{higher:.5,lower:.5,tie:0},baseline:{higher:.5,lower:.5,tie:0}};
const hist=(sport="NBA",market="points")=>Array.from({length:35},(_,i)=>({sport,market,playerId:"p",eventId:"g"+i,officialFinal:true,value:i<7?30:10,opponent:i<7?"BOS":"NYK",startAt:new Date(Date.parse(at)-(i+1)*86400000).toISOString(),availableAt:new Date(Date.parse(at)-(i+1)*86400000+3600000).toISOString(),workload:{unit:"minutes",value:i<5?34:28}}));
const shot={revision:"nba_box_reconciled_shot_zone_shadow_v1",researchOnly:true,approved:false,knownThrough:at,packets:[hash],probability:{higher:.9,lower:.1,tie:0}};
test("verified shot-zone, long history, H2H and workload influence actual frozen probability",()=>{
 const i=historyIndex(hist(),at),base=candidate(o,i,at),x=candidate({...o,shotZoneShadow:shot},i,at);
 assert.equal(x.revision,REV);assert.equal(x.history.headToHead.n,7);
 assert.equal(x.history.last15.n,15);assert.equal(x.history.all.n,35);
 assert.ok(x.workload.factor>1);assert.ok(x.probability.higher>base.probability.higher);
 assert.ok(x.verifiedSpecialists.some(r=>r.name==="shotZoneShadow"));
 assert.equal(x.liveRecommendationEligible,false);assert.equal(x.approved,false);
 assert.deepEqual(o.probability,{higher:.5,lower:.5,tie:0});
});
test("late, unsupported, contradictory and unverified facts never enter candidate",()=>{
 const rows=hist(),bad={...rows[0],value:99};
 const index=historyIndex([...rows,bad,{...rows[1],eventId:"late",availableAt:"2026-11-29T18:00:00Z"},{...rows[1],eventId:"unverified",officialFinal:false}],at);
 const x=candidate({...o,shotZoneShadow:{...shot,knownThrough:"2026-11-29T18:00:00Z"}},index,at);
 assert.equal(x.history.all.n,34);assert.equal(x.verifiedSpecialists.length,0);
 assert.ok(x.missing.includes("market_specific_shot_zone"));
 assert.ok(x.missing.includes("positive_pregame_participation"));
 assert.equal(candidate({...o,period:"first_half"},index,at),null);
 const y=candidate(o,index,at,{status:"out",reportedAt:at,receiptDigest:hash,positiveParticipationVerified:false});
 assert.equal(y.status,"withheld_official_status");assert.equal(y.probability,undefined);
 const z=candidate(o,index,at,{status:"out",reportedAt:at,receiptDigest:"wrong"});
 assert.equal(z.status,"paper_challenger");
});
test("both NFL and NHL verified context influences probability without multiplying shared factors",()=>{
 for(const [sport,market,revision,digests] of [["NFL","rushing_yards","nfl_verified_position_workload_shadow_v1",{gameSnapshotSha256:hash,weeklyPositionsSha256:hash}],["NHL","sog","nhl_exact_skater_position_shadow_v1",{packetSha256:hash}]]){
  const row={...o,sport,market,positionShadow:{revision,...digests,researchOnly:true,approved:false,knownThrough:at,probability:{higher:.8,lower:.2,tie:0}},
   teamMatchupShadow:{revision:"verified_team_workload_matchup_shadow_v1",packet:hash,researchOnly:true,approved:false,knownThrough:at,probability:{higher:.8,lower:.2,tie:0}}};
  const x=candidate(row,historyIndex(hist(sport,market),at),at);
  assert.equal(x.verifiedSpecialists.length,2);assert.equal(x.components.filter(v=>v.name==="matchup").length,1);
  assert.equal(x.components.find(v=>v.name==="matchup").probability.higher,.8);
  assert.ok(x.probability.higher<.8);
 }
});
test("grading compares exact frozen probabilities on independent finals including ties",()=>{
 const x=candidate({...o,shotZoneShadow:shot},historyIndex(hist(),at),at);
 const row={...o,parityContextShadow:x,officialFinalAt:"2026-11-30T02:00:00Z",outcome:"higher"};
 const results=evaluate([row,{...row,eventId:"other",outcome:"tie"},{...row,eventId:"pending",outcome:"pending"}]);
 assert.equal(results.length,1);assert.equal(results[0].rows,2);assert.equal(results[0].ties,1);
 assert.equal(results[0].againstIncumbent.decisionCount,1);assert.equal(results[0].approved,false);
 assert.equal(evaluate([{...row,parityContextShadow:{...x,knownThrough:"2026-11-30T00:00:00Z"}}]).length,0);
});
