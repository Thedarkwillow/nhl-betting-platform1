"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const B=require("../src/fresh-nfl-positive-evidence.cjs");
const at="2026-12-21T22:00:00Z",startAt="2026-12-21T23:00:00Z",eventId="2026_16_KC_DEN";
const o={sport:"NFL",eventId,playerId:"00-0000001",team:"KC",opponent:"DEN",startAt};
const roster=()=>({kind:"nfl_exact_official_game_day_active_roster_v1",gameId:eventId,fullGameRosterAuthenticated:true,firstGitSourceVerified:true,
 capturedAt:"2026-12-21T21:45:00Z",firstGitCommittedAt:"2026-12-21T21:46:00Z",entries:["KC","DEN"].flatMap((team,i)=>Array.from({length:47},(_,j)=>({gameId:eventId,team,gsisId:"00-"+String(i*100+j+1).padStart(7,"0"),status:"active",sourcePlayerAndGSISExact:true,signedOrAuthenticatedOfficialPublication:true,sourceUrl:"https://www.nfl.com/game/official"})))});
test("positive full-game roster uses actual strict gameDay and assess readers",()=>{
 const q=B.status(o,at,{rosters:[roster()]});assert.equal(q.status,"active");assert.equal(q.positiveParticipationVerified,true);assert.match(q.receiptDigest,/^[a-f0-9]{64}$/);assert.equal(q.proof.firstGitAt,"2026-12-21T21:46:00Z");
});
test("missing roster, wrong game, post-capture receipt, conflicting kickoff and incomplete roster fail closed",()=>{
 for(const r of [null,{...roster(),gameId:"2026_15_KC_DEN"},{...roster(),firstGitCommittedAt:"2026-12-21T22:01:00Z"},{...roster(),eventStartsAt:"2026-12-21T23:10:00Z"},{...roster(),entries:roster().entries.slice(0,93)}])assert.equal(B.status(o,at,{rosters:r?[r]:[]}),null);
});
test("player absent from roster is not confirmed; no medical or roster clearance by omission",()=>{
 assert.equal(B.status({...o,playerId:"00-9999999"},at,{rosters:[roster()]}),null);
 assert.equal(B.status(o,at,{rosters:[roster(),roster()]}),null);
});
test("exact adverse source remains hold even against positive roster; tied discrepancies are not unknown",()=>{
 const pack=(status,digest)=>({first:"2026-12-21T21:59:00Z",digest,doc:{rows:[{eventId,team:"KC",playerId:o.playerId,startAt,status,reportedAt:"2026-12-21T21:55:00Z"}]}});
 const a=pack("out","a".repeat(64)),b=pack("doubtful","b".repeat(64));
 assert.equal(B.status(o,at,{rosters:[roster()],statuses:[a]}).status,"out");
 const q=B.status(o,at,{rosters:[roster()],statuses:[a,b]});assert.equal(q.status,"conflict");assert.equal(q.positiveParticipationVerified,false);
 assert.equal(B.status(o,at,{rosters:[roster()],statuses:[{...a,first:"2026-12-21T22:05:00Z"}]}).status,"active");
});
test("positive proof attaches only to the same exact score row and does not change probability or other context",()=>{
 const q=B.status(o,at,{rosters:[roster()]});
 const mass={higher:.3,lower:.6,tie:.1};
 const r={...o,archivedContextShadow:{knownThrough:at,availability:{positiveParticipationVerified:true,digest:q.receiptDigest}},lineupConditionedShadow:{knownThrough:at,probability:mass,completeInjuryContextVerified:false,currentLineupVerified:false}};
 assert.equal(B.attach({...r,playerId:"00-9999999"},q,at),false);
 assert.equal(B.attach(r,q,at),true);assert.equal(r.lineupConditionedShadow.playerParticipationVerified,true);
 assert.deepEqual(r.lineupConditionedShadow.probability,mass);assert.equal(r.lineupConditionedShadow.currentLineupVerified,false);assert.equal(r.lineupConditionedShadow.completeInjuryContextVerified,false);
});
test("exact verified inactive is held; signed roster absence alone is not inactive",()=>{
 const r=roster();const x=r.entries[0];r.entries.push({...x,gsisId:"00-9999999",status:"inactive"});
 assert.equal(B.status({...o,playerId:"00-9999999"},at,{rosters:[r]}).status,"inactive");
 r.entries.at(-1).signedOrAuthenticatedOfficialPublication=false;
 assert.equal(B.status({...o,playerId:"00-9999999"},at,{rosters:[r]}),null);
});
test("a copied or hand-constructed positive proof cannot bind score metadata",()=>{
 const q=B.status(o,at,{rosters:[roster()]});
 const r={...o,archivedContextShadow:{knownThrough:at,availability:{positiveParticipationVerified:true,digest:q.receiptDigest}},lineupConditionedShadow:{knownThrough:at}};
 assert.equal(B.attach(r,{...q},at),false);
});
test("explicit conflicting adverse evidence is withheld by the actual parity candidate, no model mass",()=>{
 const {archivedCandidate,historyIndex}=require("../src/model-parity-context.cjs"),rows=Array.from({length:12},(_,i)=>({sport:"NFL",market:"rushing_yards",playerId:o.playerId,eventId:"old"+i,opponent:"DEN",startAt:new Date(Date.parse(at)-(i+2)*86400000).toISOString(),availableAt:new Date(Date.parse(at)-(i+2)*86400000+3600000).toISOString(),officialFinal:true,value:i+10}));
 const q=archivedCandidate({...o,market:"rushing_yards",tier:"goblin",period:"full_game",line:15.5,estimatedOutcomeMass:{higher:.5,lower:.5,tie:0}},historyIndex(rows,at),at,{status:"conflict",reportedAt:at,receiptDigest:"d".repeat(64)});
 assert.equal(q.status,"withheld_official_status");assert.equal(q.availability.status,"conflict");assert.equal(q.probability,undefined);
});
