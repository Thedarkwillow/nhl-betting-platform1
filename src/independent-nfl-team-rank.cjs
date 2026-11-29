'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {nativeDigest} = require('./independent-nfl-position-input.cjs');
const digest = '17a055bd10a267ac9f408dbbcd22aa080069cfb1720c4465f02ff39a5d05a2d7';
const verifiedAt = '2026-11-29T06:03:12.999Z';
const columns = {passing:3,rushing:4,receiving:5};

function teamRankInputs(doc, asOf) {
  if (doc.__archiveDigest !== nativeDigest || !(doc.__archiveKnownAt <= asOf) || !(Date.parse(verifiedAt) <= asOf)) return null;
  const bytes = fs.readFileSync(path.join(__dirname,'../research/independent-native/nfl-team-yards-2026.json'));
  if (createHash('sha256').update(bytes).digest('hex') !== digest) throw Error('Team yardage packet digest mismatch.');
  const rows = new Map(JSON.parse(bytes).rows.map(r=>[JSON.stringify([r[0],r[2]]),r]));
  const teams = new Set(doc.games.flatMap(g=>[g.home,g.away]));
  const cache = new Map();
  function table(week,market) {
    const values = new Map([...teams].map(t=>[t,[]]));
    if (teams.size !== 32) return null;
    const missing = new Set();
    for (const game of doc.games.filter(g=>g.week<week)) {
      if (!game.completedScoreObserved || !(Date.parse(game.startAt)<asOf)) return null;
      for (const [def,off] of [[game.home,game.away],[game.away,game.home]]) {
        const r = rows.get(JSON.stringify([game.gameId,def]));
        if (r?.[1]!==off || !Number.isInteger(r[columns[market]])) { missing.add(def); continue; }
        values.get(def).push(r[columns[market]]);
      }
    }
    return [...values].filter(([t,a])=>!missing.has(t)&&a.length>=5).map(([team,a])=>({team,games:a.length,allowedPerGame:a.reduce((s,v)=>s+v,0)/a.length}));
  }
  return function lookup(offer, game) {
    if (!Object.hasOwn(columns,offer.market) || !(Date.parse(game.startAt)>asOf+900000)) return null;
    const key = game.week+'|'+offer.market;
    if (!cache.has(key)) cache.set(key,table(game.week,offer.market));
    const league = cache.get(key);
    const own = league?.find(r=>r.team===offer.opponent);
    return own ? {...own,rankMostAllowed:league.length===32?1+league.filter(r=>r.allowedPerGame>own.allowedPerGame).length:null,
      qualifiedTeams:league.length,scope:'team yards allowed per completed prior-week game',derivedFrom:digest,verifiedAt} : null;
  };
}
module.exports = {teamRankInputs};
