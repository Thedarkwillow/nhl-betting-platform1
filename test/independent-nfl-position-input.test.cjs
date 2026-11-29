'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {positionInputs,nativeDigest,verifiedAt} = require('../src/independent-nfl-position-input.cjs');
const {archive,freeze,grade,sha} = require('../scripts/independent-nfl-prop-trial.cjs');
const path = require('node:path');
const doc = archive(path.join(__dirname,'../research/pickfinder-public-nfl-v1/season',nativeDigest+'.json'),nativeDigest,verifiedAt);
const clock = Date.parse(verifiedAt)+1000;
const game = doc.games.find(g=>g.week===12 && g.away==='TEN' && g.home==='JAX');
const playerId = doc.rosters.find(r=>r.week===12 && r.team==='JAX' && r.name==='Trevor Lawrence').gsisId;
const offer = {gameId:game.gameId,playerId,market:'passing',line:200.5,side:'Higher'};

test('future trial uses pinned prior-game position and preserves the source-time cutoff',()=>{
  assert.equal(positionInputs(doc,clock-2000),null);
  assert.equal(positionInputs({...doc,__archiveDigest:'x'},clock),null);
  const frozen = freeze({season:2026,source:'synthetic research threshold',offers:[offer,{...offer,line:210.5}]},[doc],new Date(clock).toISOString());
  const p = frozen.rows[0].positionMatchup;
  assert.equal(p.position,'QB');
  assert.ok(p.opponentGames>=4 && p.opponentRate>0);
  assert.ok(Number.isFinite(p.offenseDefense));
  assert.deepEqual(p,frozen.rows[1].positionMatchup);
  const bytes = Buffer.from(JSON.stringify(frozen));
  const later = {...doc,__archiveDigest:'b'.repeat(64),observedAt:'2026-12-01T00:00:00Z',__archiveKnownAt:Date.parse('2026-12-01T00:00:01Z'),
    games:[{...game,completedScoreObserved:true}],playerRows:[{gameId:game.gameId,playerId,team:'JAX',opponent:'TEN',gameStartAt:game.startAt,stats:{attempts:20,passing_yards:150}}]};
  const result = grade(bytes,sha(bytes),later).positionProjectionByMarket.passing;
  assert.equal(result.observations,1);
  assert.equal(result.challengerMAE,Math.abs(p.offenseDefense-150));
  const missing = grade(bytes,sha(bytes),{...later,playerRows:[]}).positionProjectionByMarket.passing;
  assert.equal(missing.pending,1);
  assert.equal(missing.observations,0);
});

test('team opponent rank requires full reconciliation and a pregame receipt',()=>{
  const {teamRankInputs} = require('../src/independent-nfl-team-rank.cjs');
  assert.equal(teamRankInputs(doc,clock),null);
  const t = Date.parse('2026-11-29T06:10:00Z');
  const rank = teamRankInputs(doc,t)({market:'passing',opponent:'TEN'},game);
  assert.equal(rank.qualifiedTeams,32);
  assert.ok(rank.rankMostAllowed>=1 && rank.rankMostAllowed<=32);
  assert.ok(rank.games>=5);
  assert.equal(teamRankInputs(doc,t)({market:'kicking',opponent:'TEN'},game),null);
});
