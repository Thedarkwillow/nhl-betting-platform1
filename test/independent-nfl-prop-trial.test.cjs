'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {grade,sha}=require('../scripts/independent-nfl-prop-trial.cjs');
const p={gameId:'2026_12_ABC_DEF',playerId:'00-0000001',startAt:'2026-11-29T18:00:00Z',team:'ABC',opponent:'DEF',side:'Higher',line:39.5,market:'receiving',baseline:.5,challenger:.7};
const bytes=Buffer.from(JSON.stringify({kind:'independent_nfl_screenshot_trial_v1',sourceDigests:['a'.repeat(64)],clock:'2026-11-29T05:00:00Z',rows:[p]}));
const later={kind:'nflverse_public_native_history_v1',attribution:{url:'https://github.com/nflverse/nflverse-data',licenseUrl:'https://creativecommons.org/licenses/by/4.0/'},__archiveKnownAt:Date.parse('2026-11-30T12:00:01Z'),__archiveDigest:'b'.repeat(64),observedAt:'2026-11-30T12:00:00Z',games:[{gameId:p.gameId,startAt:p.startAt,completedScoreObserved:true,home:'DEF',away:'ABC'}],playerRows:[{...p,gameStartAt:p.startAt,stats:{targets:5,receiving_yards:40}}]};
test('committed trial grades on the same player, game, team and completed result',()=>{
 const r=grade(bytes,sha(bytes),later);
 assert.equal(r.decisionCount,1);assert.equal(r.benchmark.brier,.25);assert.ok(r.candidate.brier<.10);
 assert.throws(()=>grade(bytes,'0'.repeat(64),later));
 assert.throws(()=>grade(bytes,sha(bytes),{...later,attribution:null}));
 assert.throws(()=>grade(bytes,sha(bytes),{...later,__archiveDigest:'a'.repeat(64)}));
 for(const changes of [{games:[]},{playerRows:[]},{playerRows:[...later.playerRows,...later.playerRows]},
   {playerRows:[{...later.playerRows[0],team:'DEF'}]},{observedAt:p.startAt}]){
  assert.equal(grade(bytes,sha(bytes),{...later,...changes}).pending,1);
 }
});
