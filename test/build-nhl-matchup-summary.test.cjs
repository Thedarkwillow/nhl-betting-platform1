'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parse}=require('../scripts/build-nhl-matchup-summary.cjs');
const at='2026-12-30T11:48:00Z';
const ids=[1,2,3,4,5,6,7,8,9,10,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,28,29,30,52,54,55,68];
const fixture=()=>({total:32,data:ids.map(teamId=>({teamId,seasonId:20262027,gameTypeId:2,gamesPlayed:30,goalsFor:90,goalsAgainst:90,goalsForPerGame:3,goalsAgainstPerGame:3,shotsForPerGame:30,shotsAgainstPerGame:30,powerPlayPct:.2,penaltyKillPct:.8}))});
const call=d=>parse(Buffer.from(JSON.stringify(d)),at);
test('complete exact team membership retains balanced regular season summary',()=>{
 const result=call(fixture());
 assert.equal(result.rows.length,32);assert.equal(new Set(result.rows.map(r=>r[0])).size,32);
 assert.equal(result.rows.reduce((a,r)=>a+r[1],0)/2,480);
 assert.equal(result.rows.reduce((a,r)=>a+r[4],0),28800);
 assert.match(result.digest,/^[a-f0-9]{64}$/);
 const bare=fixture();bare.data.forEach(r=>delete r.gameTypeId);assert.equal(call(bare).rows.length,32);
 const strings=fixture();strings.data.forEach(r=>{r.teamId=String(r.teamId);r.gameTypeId='2';});assert.deepEqual(call(strings).rows,result.rows);
});
test('object prototype keys and coerced values cannot replace missing official team identity',()=>{
 for(const value of ['constructor','__proto__','toString','01','1.0',' 1 ',[1],true,null]){
  const d=fixture();d.data[0].teamId=value;
  assert.throws(()=>call(d),/Invalid NHL official team summary row/);
 }
});
test('reject explicitly conflicting game type, duplicate or unknown team',()=>{
 for(const change of [{gameTypeId:3},{gameTypeId:'3'},{teamId:2},{teamId:999}]){
  const d=fixture();Object.assign(d.data[0],change);
  assert.throws(()=>call(d),/Invalid NHL official team summary row/);
 }
});
test('original total balance and completeness checks remain intact',()=>{
 const d=fixture();d.data[0].goalsFor=93;d.data[0].goalsForPerGame=3.1;
 assert.throws(()=>call(d),/totals do not balance/);
 const incomplete=fixture();incomplete.data.pop();assert.throws(()=>call(incomplete),/Incomplete/);
});
