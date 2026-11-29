'use strict';
const fs = require('node:fs');
const {archive, sha} = require('./independent-nfl-prop-trial.cjs');
const {project} = require('./build-public-nfl-passing-research.cjs');

const fields = {passing: ['attempts'], receiving: ['targets'], rushing: ['carries'], kicking: ['fg_att','pat_att']};

function buildContext(bytes, commitment, doc) {
  if (sha(bytes) !== commitment) throw Error('Frozen commitment mismatch.');
  const trial = JSON.parse(bytes);
  if (trial.kind !== 'independent_nfl_screenshot_trial_v1' || !trial.sourceDigests.includes(doc.__archiveDigest) ||
      !(doc.__archiveKnownAt <= Date.parse(trial.clock))) throw Error('Pregame source unavailable.');
  const packets = new Map();
  const key = (event, player) => JSON.stringify([event, player]);
  const native = new Map(doc.playerRows.map(r => [key(r.gameId, r.playerId), r]));
  const rows = trial.rows.map(offer => {
    if (!packets.has(offer.market)) packets.set(offer.market, project(doc, doc.__archiveDigest, offer.market).rows);
    const games = packets.get(offer.market);
    const recent = games.filter(r => r.playerId === offer.playerId).sort((a,b) => b.eventAt.localeCompare(a.eventAt)).slice(0,5);
    const workload = recent.map(r => {
      const stats = native.get(key(r.eventId, r.playerId)).stats;
      const counts = fields[offer.market].map(f => stats[f]);
      return {eventId:r.eventId, count: counts.every(n => Number.isInteger(n) && n >= 0) ? counts.reduce((a,b)=>a+b,0) : null};
    });
    const allowed = new Map();
    for (const r of games.filter(r => r.opponent === offer.opponent)) {
      allowed.set(r.eventId, (allowed.get(r.eventId) ?? 0) + r.value);
    }
    const values = [...allowed.values()];
    return {playerId:offer.playerId,name:offer.name,gameId:offer.gameId,opponent:offer.opponent,market:offer.market,
      workloadUnit:fields[offer.market].join(' + '),recentQualifyingWorkload:workload,
      defensiveGames:values.length,opponentQualifyingTotalPerGame:values.length ? values.reduce((a,b)=>a+b,0)/values.length : null,
      injuryStatus:null,expectedPlayingTime:null,exactTwoSidedPrice:null};
  });
  return {kind:'independent_nfl_pregame_context_v1',commitment,sourceDigest:doc.__archiveDigest,observedAt:doc.observedAt,
    scope:'Workload covers up to five games with a recorded opportunity. Opponent averages sum qualifying archived rows per represented game. Historical workload does not establish expected playing time.',rows};
}
if (require.main === module) {
  const [freeze, commitment, file, digest, knownAt, output] = process.argv.slice(2);
  const result = buildContext(fs.readFileSync(freeze), commitment, archive(file,digest,knownAt));
  fs.writeFileSync(output, JSON.stringify(result,null,2)+'\n', {flag:'wx',mode:0o600});
}
module.exports = {buildContext};
