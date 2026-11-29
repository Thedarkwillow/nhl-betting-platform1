'use strict';

const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {createHash} = require('node:crypto');
const {state, update, candidate} = require('./nfl-position-opportunity-matchup.cjs');
const {SPEC} = require('./nfl-dedicated-core-market-lab.cjs');

const nativeDigest = '0026b5503334d22d9e314bd047b02fbc127f57cdb1721c247cc65d592070e626';
const packetDigest = '0b86e42e5b90e3cf264c920b23a908928195a00124040bea3214ca4a4ae01aa4';
const verifiedAt = '2026-11-29T06:00:17.999Z';
const markets = {passing:'passing_yards', rushing:'rushing_yards', receiving:'receiving_yards'};
const key = (...parts) => JSON.stringify(parts);

function positionInputs(doc, asOf) {
  if (doc.__archiveDigest !== nativeDigest || !(doc.__archiveKnownAt <= asOf) || !(Date.parse(verifiedAt) <= asOf)) return null;
  const bytes = readFileSync(join(__dirname, '../research/independent-native/nfl-weekly-positions-2026.json'));
  if (createHash('sha256').update(bytes).digest('hex') !== packetDigest) throw Error('Weekly position packet digest mismatch.');
  const packet = JSON.parse(bytes);
  const roles = new Map();
  for (const [id,team,position,weeks] of packet.groups) {
    for (const week of weeks) roles.set(key(id,team,week),position);
  }
  const rows = [];
  for (const p of doc.playerRows) {
    const position = roles.get(key(p.playerId,p.team,p.week));
    if (!position) continue;
    for (const market of Object.values(markets)) {
      const spec = SPEC[market];
      const opportunity = p.stats[spec.roleExposure || spec.exposure];
      if (spec.role && spec.role !== position || !(opportunity > 0)) continue;
      rows.push({gameId:p.gameId, start:Date.parse(p.gameStartAt), season:doc.season, week:p.week,
        playerId:p.playerId, team:p.team, opponent:p.opponent, position, market, opportunity,
        rateExposure:p.stats[spec.exposure], rawStat:p.stats[spec.target], value:p.stats[spec.target]});
    }
  }
  rows.sort((a,b)=>a.start-b.start || a.gameId.localeCompare(b.gameId));
  const states = new Map();
  return function project(offer, game) {
    const market = markets[offer.market];
    if (!market || game.season !== doc.season || !(Date.parse(game.startAt) > asOf + 900000)) return null;
    const cutoff = Math.min(asOf,Date.parse(game.startAt)-48*3600000);
    const cacheKey = key(game.week,cutoff);
    if (!states.has(cacheKey)) {
      const c = state();
      update(c, rows.filter(r=>r.week<game.week && r.start<cutoff));
      states.set(cacheKey,c);
    }
    const result = candidate(states.get(cacheKey),{market,season:doc.season,historicalPlayerId:offer.playerId,team:offer.team,opponent:offer.opponent});
    if (!result) return null;
    return {revision:'nfl_position_opportunity_matchup_v1',derivedFrom:packetDigest,verifiedAt,
      position:result.position,baseline:result.baseline,positionDefense:result.positionDefense,
      offenseDefense:result.offenseDefense,opponentGames:result.defense.season.games,
      opponentAppearances:result.defense.season.appearances,opponentRate:result.defense.season.perOpportunity,
      units:market==='receiving_yards'?'yards per reception':market==='rushing_yards'?'yards per carry':'yards per pass attempt',
      researchOnly:true};
  };
}
module.exports = {positionInputs, nativeDigest, verifiedAt};
