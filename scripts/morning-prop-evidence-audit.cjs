"use strict";

const fs = require("node:fs");
const {immutable, rosterJoin, sha} = require("./morning-board-identity-join.cjs");
const {build} = require("./build-current-prop-identity-context.cjs");
const {ROOT, nflSeason} = require("./build-current-prop-nfl-rush-context.cjs");
const {dayClock, morningCronSlot, actualMorningTrigger, externalEvidence} = require("./public-morning-readiness.cjs");
const {history} = require("./morning-paper-research.cjs");
const {statusFor} = require("./pickfinder-nba-official-availability.cjs");
const {classify} = require("../src/operator-prop-research-scope.cjs");
const {sameSlot} = require("../src/public-morning-board-proof.cjs");
const {makeArchive} = require("../src/morning-r2-archive.cjs");
const {COLUMNS, offeredSides} = require("../src/partner-prizepicks-board.cjs");
const {operatorLabel} = require("../src/morning-prop-market-history.cjs");
const teamContext = require("./morning-team-matchup-paper.cjs");
const positionContext = require("./morning-court-ice-role-shadow.cjs");
const shotContext = require("./nba-shot-zone-paper.cjs");
const goalieContext = require("./morning-goalie-saves-shadow.cjs");
const {makeRoleShadow} = require("./morning-nfl-role-shadow.cjs");
const {originalScope} = require("../src/underdog-original-market-scope.cjs");

const sports = ["NBA", "NHL", "NFL"];
const platforms = ["PrizePicks", "Underdog"];
const dt = Date.parse;
const digest = value => /^[0-9a-f]{64}$/.test(value ?? "");
const encode = value => Buffer.from(JSON.stringify(value) + "\n");
const read = (archive, key) => archive.read(key, {missingOk: true});
const json = raw => raw ? JSON.parse(raw) : null;
const iso = value => Number.isFinite(dt(value)) ? new Date(dt(value)).toISOString() : null;
const count = (obj, name) => { obj[name] = (obj[name] ?? 0) + 1; };

const auditFailures = new Set([
  "bad_board_receipt", "bad_board_digest", "bad_board_scope", "bad_native_board", "bad_partner_board",
  "r2_read_denied", "r2_write_denied", "r2_transport_failed", "r2_object_too_large", "immutable_readback_mismatch"
]);

function diagnosedArchive(env) {
  const rejections = new Map();
  const known = new Set(["NoSuchBucket", "AccessDenied", "InvalidAccessKeyId", "SignatureDoesNotMatch",
    "InvalidArgument", "AuthorizationHeaderMalformed", "RequestTimeTooSkewed", "InvalidToken", "NoSuchKey"]);
  const archive = makeArchive({account: env.MORNING_R2_ACCOUNT_ID, bucket: env.MORNING_R2_BUCKET,
    access: env.MORNING_R2_ACCESS_KEY_ID, secret: env.MORNING_R2_SECRET_ACCESS_KEY}, {
    client: async (url, options) => {
      // Reads are idempotent: retry transport errors and 5xx up to 3 attempts (runs 48134922953 failed on
      // different scopes each attempt with r2_transport_failed). Writes are never retried here.
      const read = ["GET", "HEAD", undefined].includes(options?.method);
      let response;
      for (let attempt = 1; ; attempt++) {
        try { response = await fetch(url, options); } catch (error) {
          if (!read || attempt >= 3) throw error;
          await new Promise(r => setTimeout(r, 500 * attempt)); continue;
        }
        if (read && response.status >= 500 && attempt < 3) { await new Promise(r => setTimeout(r, 500 * attempt)); continue; }
        break;
      }
      if (!response.ok && response.status !== 404) {
        const text = (await response.clone().text()).slice(0, 2048);
        const code = /<Code>([A-Za-z0-9]+)<\/Code>/.exec(text)?.[1];
        const summary = {method: options.method, http: response.status, code: known.has(code) ? code : null};
        const key = JSON.stringify(summary);
        rejections.set(key, {...summary, requests: (rejections.get(key)?.requests ?? 0) + 1});
      }
      return response;
    }
  });
  return {archive, rejections};
}

async function readScheduledBoard(archive, platform, sport, date, slot, auditAt) {
  const prefix = ["morning", date, slot].join("/");
  const underdog = platform === "Underdog";
  const base = prefix + (underdog ? "/underdog-native/scheduled/" : "/partner-prizepicks/") + sport;
  const receipt = json(await read(archive, base + (underdog ? "-receipt.json" : "-scheduled-receipt.json")));
  if (!receipt) return null;
  const observedAt = underdog ? receipt.at : receipt.observedAt;
  const hash = underdog ? receipt.archiveDigest : receipt.sha256;
  const rowCount = underdog ? receipt.rows : receipt.count;
  if (receipt.kind !== (underdog ? "underdog_scheduled_paper_input_v1" : "scheduled_direct_partner_scope_receipt_v1") ||
      receipt.sport !== sport || receipt.date !== date || receipt.slot !== slot || !digest(hash) ||
      !Number.isSafeInteger(rowCount) || rowCount < 1 || rowCount > 25000 ||
      ![observedAt, receipt.readbackAt].every(time => sameSlot(time, date, slot)) ||
      !(dt(observedAt) <= dt(receipt.readbackAt) && dt(receipt.readbackAt) <= dt(auditAt))) throw Error("bad_board_receipt");
  const bytes = await read(archive, base + (underdog ? "-" + hash : "") + ".json");
  if (!bytes || sha(bytes) !== hash) throw Error("bad_board_digest");
  const doc = json(bytes);
  if (doc.sport !== sport || !Array.isArray(doc.rows) || doc.rows.length !== rowCount) throw Error("bad_board_scope");
  if (underdog) {
    if (doc.kind !== "restricted_underdog_native_research_v1" || doc.platform !== platform || (doc.trigger !== "schedule" && !(externalEvidence(doc)&&externalEvidence(receipt))) ||
        doc.slot !== slot || doc.date !== date || doc.at !== observedAt || doc.source !== "https://api.underdogfantasy.com/v1/over_under_lines" ||
        doc.sourceDigest !== receipt.sourceDigest || !digest(doc.sourceDigest) || doc.appAvailabilityVerified !== false ||
        !(Math.abs(dt(doc.httpDate) - dt(observedAt)) <= 120000)) throw Error("bad_native_board");
  } else if (doc.kind !== "original_partner_projection_snapshot_v1" || doc.source !== "partner-api.prizepicks.com" ||
      doc.observedAt !== observedAt || !/^\d+$/.test(receipt.runId ?? "") ||
      doc.schedule?.runId !== receipt.runId || doc.schedule?.cron !== receipt.cron ||
      !(morningCronSlot(receipt.cron, dt(observedAt), [3, 13, 33]) === slot || (receipt.triggerIdentification==="actual_hour_schedule_recovery"&&actualMorningTrigger(receipt.cron,dt(observedAt),[3,13,33],{recover:true}).slot===slot) || (externalEvidence(receipt)&&externalEvidence(doc.schedule)&&receipt.cron===null&&["3","13","33"].includes(receipt.attempt)&&doc.schedule.attempt===receipt.attempt)) ||
      JSON.stringify(doc.columns) !== JSON.stringify(COLUMNS)) throw Error("bad_partner_board");
  return {platform, sport, date, slot, observedAt, sourceDigest: hash, rows: doc.rows};
}

function normalize(board) {
  return board.rows.map((raw, index) => {
    if (board.platform === "Underdog") {
      const n = raw.native;
      const scope = originalScope(board.sport, n?.sourceMarket, n?.displayMarket);
      return {
        index, offerId: raw.offerId, providerPlayerId: raw.providerPlayerId, providerEventId: raw.providerEventId,
        identity: raw.identity?.sport === board.sport && raw.identity?.observedAt === board.observedAt &&
          iso(raw.identity.startAt) === iso(n?.startAt) ? raw.identity : null,
        market: scope?.market, period: scope?.period, tier: n?.lineType, line: n?.threshold,
        sides: n?.sides?.filter(x => ["higher", "lower"].includes(x.side)).map(x => ({
          side: x.side, sideId: x.id, modifier: Number.isFinite(x.payoutMultiplier) ? x.payoutMultiplier : null
        })) ?? []
      };
    }
    const row = Object.fromEntries(COLUMNS.map((name, i) => [name, raw?.[i]]));
    const scope = classify({sport: board.sport, platform: board.platform, market: operatorLabel(board.sport, row.market),
      period: row.period, participantCount: row.combo === true || row.eventType === "combo" ? 2 : 1});
    const pregame = row.status === "pre_game" && row.inGame !== true && row.isLive !== true &&
      dt(row.lineUpdatedAt) <= dt(board.observedAt) && dt(row.eventStartsAt) > dt(board.observedAt);
    return {
      index, offerId: row.projectionId, providerPlayerId: row.providerPlayerId, providerEventId: row.providerGameId,
      identity: pregame && scope.status === "mapped_scope" && row.player && row.team && row.opponent ? {
        sport: board.sport, player: row.player, team: row.team, opponent: row.opponent, startAt: iso(row.eventStartsAt),
        observedAt: board.observedAt, position: row.position ?? undefined
      } : null,
      market: scope.status === "mapped_scope" ? scope.market : null, period: scope.segment, tier: row.tier, line: row.line,
      sides: pregame ? offeredSides(row.tier, row.offeredWagerTypes, board.observedAt).map(side => ({side: side.toLowerCase(), modifier: null})) : []
    };
  });
}

function indexHistory(rows, asOf) {
  const indexed = new Map();
  for (const row of rows) {
    if (row.officialFinal !== true || !Number.isSafeInteger(row.value) ||
        !(dt(row.startAt) < dt(row.availableAt) && dt(row.availableAt) <= dt(asOf))) continue;
    const key = JSON.stringify([row.sport, row.market, row.playerId]);
    if (!indexed.has(key)) indexed.set(key, new Map());
    const appearances = indexed.get(key);
    if (!appearances.has(row.eventId)) appearances.set(row.eventId, row);
    else {
      const old = appearances.get(row.eventId);
      if (!old || old.value !== row.value || old.startAt !== row.startAt ||
          old.opponent !== row.opponent || JSON.stringify(old.workload) !== JSON.stringify(row.workload)) {
        appearances.set(row.eventId, null);
      }
    }
  }
  return indexed;
}

function historyFor(index, offer, asOf) {
  if (offer.period !== "full_game") return null;
  const rows = [...(index.get(JSON.stringify([offer.sport, offer.market, offer.playerId]))?.values() ?? [])]
    .filter(row => row && row.eventId !== offer.eventId).sort((a, b) => dt(b.startAt) - dt(a.startAt));
  if (!rows.length) return null;
  const hits = entries => {
    const result = {n: entries.length, higher: 0, lower: 0, pushes: 0};
    for (const row of entries) count(result, row.value > offer.line ? "higher" : row.value < offer.line ? "lower" : "pushes");
    return result;
  };
  const season = value => {
    if (offer.sport === "NFL") return nflSeason(value);
    const d = new Date(value);
    return d.getUTCFullYear() - (d.getUTCMonth() < 7 ? 1 : 0);
  };
  const current = season(asOf);
  const seasons = Object.fromEntries([current, current - 1, current - 2, current - 3]
    .map(year => [year, hits(rows.filter(row => (row.season ?? season(row.startAt)) === year))]));
  const byUnit = {};
  for (const row of rows.slice(0, 10)) {
    if (!Number.isFinite(row.workload?.value) || row.workload.value < 0) continue;
    const y = byUnit[row.workload.unit] ??= {n: 0, total: 0};
    y.n++;
    y.total += row.workload.value;
  }
  const workload = Object.fromEntries(Object.entries(byUnit).map(([unit, x]) => [unit, {n: x.n, average: x.total / x.n}]));
  return {last5: hits(rows.slice(0, 5)), last10: hits(rows.slice(0, 10)), seasons,
    headToHead: hits(rows.filter(r => r.opponent === offer.opponent)),
    venue: {
      home: hits(rows.filter(r => r.venue === "home")),
      away: hits(rows.filter(r => r.venue === "away"))
    }, workload};
}

function evaluate(board, identities, rows, checks = {}) {
  const normalized = normalize(board);
  const eligible = normalized.filter(r => r.identity && r.offerId && r.providerPlayerId && r.providerEventId &&
    r.market && r.period && Number.isFinite(r.line) && r.sides.length);
  const unique = new Map();
  for (const row of eligible) unique.set(row.offerId, unique.has(row.offerId) ? null : row);
  const matched = new Map(rosterJoin(board.sport, [...unique.values()].filter(Boolean), identities, board.observedAt)
    .resolved.map(row => [row.offerId, row]));
  const prior = indexHistory(rows, board.observedAt);
  const restricted = entry => {
    if (!entry) return null;
    const {probability, ...evidence} = entry;
    return evidence;
  };
  return normalized.map(row => {
    const join = unique.get(row.offerId) === row ? matched.get(row.offerId) : null;
    const base = {index: row.index, offerId: row.offerId ?? null, market: row.market === "shotsOnGoal" ? "sog" : row.market ?? null,
      period: row.period ?? null, line: Number.isFinite(row.line) ? row.line : null, tier: row.tier ?? null, sides: row.sides};
    const missing = ["exact_sportsbook_quote", "exact_entry_payout", "confirmed_pregame_workload"];
    if (!base.market || !base.period) missing.push("supported_market_period");
    if (!row.identity || !row.sides.length || base.line === null) missing.push("source_offer_scope");
    if (!join) return {...base, status: base.market && base.period ? "partial" : "unsupported", missing: [...missing, "exact_identity"]};

    const offer = {...base, sport: board.sport, platform: board.platform, eventId: join.eventId, playerId: join.playerId,
      team: join.team, opponent: join.opponent, startAt: join.startAt ?? row.identity.startAt};
    const historical = historyFor(prior, offer, board.observedAt);
    const position = checks.position?.(offer) ?? null;
    const team = checks.team?.(offer) ?? null;
    const availability = checks.status?.(offer) ?? null;
    const goalie = offer.market === "saves" ? checks.goalie?.(offer) ?? null : null;
    const shot = board.sport === "NBA" ? checks.shot?.(offer) ?? null : null;
    if (!historical) missing.push("exact_stat_history");
    if (!historical || !Object.keys(historical.workload).length) missing.push("observed_workload_history");
    if (!position) missing.push("opponent_by_position");
    if (!team) missing.push("team_matchup");
    if (board.sport === "NBA" && /^(points|pra|pr|pa|.*[Pp]ointers.*|fieldGoals.*)$/.test(offer.market) && !shot)
      missing.push("shot_zone_defense");
    if (!goalie) missing.push("positive_pregame_confirmation");
    return {...offer, historical, status: historical ? "historical_context_evaluated" : "partial", missing,
      evidence: {position: restricted(position), team: restricted(team), shot: restricted(shot), goalie: restricted(goalie), availability}};
  });
}

function movement(open, later) {
  const key = row => JSON.stringify([row.offerId, row.eventId, row.playerId, row.market, row.period, row.tier, row.startAt]);
  const index = rows => {
    const map = new Map();
    for (const row of rows) if (row.offerId && row.eventId && row.playerId && row.sides.length && row.line !== null) {
      const k = key(row);
      map.set(k, map.has(k) ? null : row);
    }
    return map;
  };
  const first = index(open), second = index(later), changed = [], counts = {
    comparableOffers: 0, lineMoves: 0, nativeSideModifierMoves: 0, laterOnlyObserved: 0, earlierOnlyObserved: 0
  };
  for (const [k, row] of second) {
    if (!row) continue;
    if (!first.has(k)) { counts.laterOnlyObserved++; continue; }
    const before = first.get(k);
    if (!before) continue;
    counts.comparableOffers++;
    const modifiers = row.sides.flatMap(s => {
      const p = before.sides.find(v => v.side === s.side && v.sideId && v.sideId === s.sideId);
      return p && Number.isFinite(p.modifier) && Number.isFinite(s.modifier) && p.modifier !== s.modifier ?
        [{side: s.side, before: p.modifier, after: s.modifier}] : [];
    });
    if (before.line !== row.line) counts.lineMoves++;
    counts.nativeSideModifierMoves += modifiers.length;
    if (before.line !== row.line || modifiers.length)
      changed.push({offerId: row.offerId, eventId: row.eventId, market: row.market, period: row.period,
        earlierLine: before.line, laterLine: row.line, modifiers});
  }
  for (const [k, row] of first) if (row && !second.has(k)) counts.earlierOnlyObserved++;
  return {counts, changed};
}

async function readStatuses(archive, board) {
  if (board.sport === "NHL") return [];
  const sport = board.sport.toLowerCase();
  // A report published on the prior Pacific date is not automatically stale.
  // Match at the original board clock; never fetch a source or extend the
  // existing NBA six-hour / NFL 72-hour publication-age gates.
  const slots = ["5", "8", "manual", "early", "midday", "afternoon", "repair"];
  const maxAge = (board.sport === "NBA" ? 6 : 72) * 3600000;
  const dates = [board.date], cutoff = dt(board.observedAt);
  if (Number.isFinite(cutoff) && /^\d{4}-\d{2}-\d{2}$/.test(board.date) && dayClock(cutoff).date === board.date) {
    const earliest = dayClock(cutoff - maxAge).date, noon = dt(board.date + "T12:00:00Z");
    for (let i = 1; i <= (board.sport === "NBA" ? 1 : 3); i++) {
      const day = new Date(noon - i * 86400000).toISOString().slice(0,10);
      if (day < earliest) break;
      dates.push(day);
    }
  }
  const pockets = await Promise.all(dates.flatMap(date => slots.map(async slot => {
    const base = "morning/" + sport + "-official-availability-v1/" + date + "/" + slot;
    const proof = json(await read(archive, base + "/receipt.json"));
    if (!proof) return null;
    if (proof.kind !== sport + "_official_availability_archive_receipt_v1" || !digest(proof.sha256) ||
        !iso(proof.readbackAt)) throw Error("bad_status_receipt");
    if (dt(proof.readbackAt) > dt(board.observedAt)) return null;
    if (dayClock(dt(proof.readbackAt)).date !== date) throw Error("bad_status_date");
    if (date !== board.date && cutoff - dt(proof.readbackAt) > maxAge) return null;
    const bytes = await read(archive, base + "/" + proof.sha256 + ".json");
    if (!bytes || sha(bytes) !== proof.sha256) throw Error("bad_status_digest");
    const doc = json(bytes);
    if (!Array.isArray(doc.rows) || doc.rows.length > 3000) throw Error("bad_status_rows");
    if (board.sport === "NBA") {
      if (doc.kind !== "nba_public_official_pregame_availability_v1" || doc.positiveParticipationVerified !== false ||
          !(dt(doc.capturedAt) <= dt(proof.readbackAt))) throw Error("bad_nba_status");
    } else if (doc.kind !== "restricted_nfl_official_pregame_status_v1" || doc.missingIsActive !== false ||
        doc.lineupsConfirmed !== false || !doc.sources?.length ||
        !doc.sources.every(x => /^https:\/\/www\.nfl\.com\/news\/nfl-week-\d+-injury-report-20\d\d-season$/.test(x.url) &&
          digest(x.sha256) && dt(x.capturedAt) <= dt(proof.readbackAt))) throw Error("bad_nfl_status");
    return {doc, first: proof.readbackAt, digest: proof.sha256};
  })));
  return pockets.filter(Boolean);
}

function statusLookup(board, receipts, identities, schedule) {
  const games = new Map();
  for (const event of schedule.games) {
    const key = String(event.eventId), prior = games.get(key);
    // Multiple timely receipts can prove the same official game. Identical
    // event clocks and ordered teams are not an ambiguity; any differing
    // identity or state is quarantined for the whole event.
    if (!games.has(key)) games.set(key, event);
    else if (!prior || !Number.isFinite(dt(event.startAt)) || dt(prior.startAt) !== dt(event.startAt) ||
        prior.home !== event.home || prior.away !== event.away || prior.status !== event.status) games.set(key, null);
  }
  const players = new Map();
  for (const event of identities) {
    for (const player of event.roster) {
      const key = JSON.stringify([event.eventId, player.playerId, player.team]);
      players.set(key, players.has(key) && players.get(key) !== player.name ? null : player.name);
    }
  }
  return offer => {
    if (board.sport === "NBA") {
      const game = games.get(offer.eventId);
      const name = players.get(JSON.stringify([offer.eventId, offer.playerId, offer.team]));
      if (!game || !name || dt(game.startAt) !== dt(offer.startAt) || offer.team === offer.opponent ||
          ![game.home,game.away].includes(offer.team) || ![game.home,game.away].includes(offer.opponent)) return null;
      return statusFor(receipts, {name, team: offer.team}, game, board.observedAt);
    }
    if (board.sport !== "NFL") return null;
    const matches = receipts.flatMap(receipt => receipt.doc.rows.filter(row =>
      row.eventId === offer.eventId && row.playerId === offer.playerId && row.team === offer.team &&
      dt(row.startAt) === dt(offer.startAt) && ["out", "doubtful", "questionable"].includes(row.status) &&
      dt(row.reportedAt) <= dt(receipt.first) && dt(board.observedAt) - dt(row.reportedAt) <= 72 * 3600000
    ).map(row => ({status: row.status, reportedAt: row.reportedAt, receiptDigest: receipt.digest,
      positiveParticipationVerified: false})));
    if (!matches.length) return null;
    matches.sort((a, b) => dt(b.reportedAt) - dt(a.reportedAt));
    return matches.some(row => dt(row.reportedAt) === dt(matches[0].reportedAt) && row.status !== matches[0].status) ?
      null : matches[0];
  };
}

function projectShotContext(packets, at) {
  const shot = shotContext.prepare(packets ?? [], at);
  return offer => {
    const scoringMarket = /^(points|pra|pr|pa|(?:two|three)Pointers(?:Made|Attempted)|fieldGoals(?:Made|Attempted))$/;
    if (!scoringMarket.test(offer.market)) return null;
    const three = offer.market.startsWith("threePointers");
    const sample = shot({...offer, market: three ? "threePointersMade" : "points", line: 0});
    if (!sample) return null;
    const {probability, zones, ...source} = sample;
    const relevant = offer.market.startsWith("twoPointers") ?
      zones.filter(x => !["corner3", "other3"].includes(x.zone)) : zones;
    return relevant.length ? {...source, zones: relevant, shotZoneContextOnly: true} : null;
  };
}

async function defaultChecks(archive, board, identities, historical) {
  const at = board.observedAt;
  const safe = promise => promise.catch(() => null);
  const [team, position, shots, goalie, statuses] = await Promise.all([
    safe(teamContext.readPacket(archive, board.sport, at)),
    board.sport === "NFL" ? null : safe(positionContext.readPacket(archive, board.sport, at)),
    board.sport === "NBA" ? safe(shotContext.readPackets(archive, at)) : null,
    board.sport === "NHL" ? safe(goalieContext.readGoalie(archive, at, identities)) : null,
    safe(readStatuses(archive, board))
  ]);
  let schedule = {games: []};
  if (board.sport === "NBA" && statuses?.length) {
    const {verifiedSchedule} = require("./collect-independent-nba-injury-morning.cjs");
    const {history: readSchedule} = require("./pickfinder-public-model-validation.cjs");
    schedule = verifiedSchedule(identities, readSchedule(ROOT, "nba-schedule"), at);
  }
  return {
    team: teamContext.prepare(team, at, historical),
    position: board.sport === "NFL" ? makeRoleShadow(ROOT, at, identities) : positionContext.prepare(position, at, identities),
    shot: projectShotContext(shots, at),
    goalie: goalie?.prediction,
    goalieHistory: goalie?.history ?? [],
    status: statusLookup(board, statuses ?? [], identities, schedule)
  };
}

function summarize(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.market, row.period]);
    const group = grouped.get(key) ?? {market: row.market, period: row.period, offers: 0, sides: 0,
      statuses: {}, missing: {}, officialStatusRows: 0, positiveGoalieRows: 0, roleMatchupRows: 0, shotZoneRows: 0};
    group.offers++;
    group.sides += row.sides.length;
    count(group.statuses, row.status);
    for (const reason of row.missing) count(group.missing, reason);
    if (row.evidence?.availability) group.officialStatusRows++;
    if (row.evidence?.goalie) group.positiveGoalieRows++;
    if (row.evidence?.position) group.roleMatchupRows++;
    if (row.evidence?.shot) group.shotZoneRows++;
    grouped.set(key, group);
  }
  return [...grouped.values()];
}

async function audit(archive, auditAt, {
  identities = async at => (await require("./current-independent-identity.cjs").asOfIdentity(archive,at)).events,
  // Per-sport history (identical to filtering the full history by sport; checked on the Dec 16 archive) keeps one
  // sport's rows in memory instead of all 1.7M. Run 49919807854 attempt 2 hit the 4 GB heap loading full history
  // once per board for all six scopes in parallel (ci-2026-12-16-morning-audit-oom).
  historical = (at, sport) => history(ROOT, at, {context: true, sport}),
  checks = defaultChecks
} = {}) {
  const {date} = dayClock(dt(auditAt));
  const cache = new Map();
  // Scopes run one at a time so at most one sport history is live; identities are cached per board time.
  const results = [];
  for (const platform of platforms) for (const sport of sports) results.push(await (async () => {
    const slots = [];
    const packets = new Map();
    for (const slot of ["06", "09"]) {
      const scope = {slot};
      try {
        const board = await readScheduledBoard(archive, platform, sport, date, slot, auditAt);
        // NBA PrizePicks is collected through The Odds API by owner policy (Dec 3); no direct scheduled receipt exists.
        if (!board) { slots.push({...scope, status: platform === "PrizePicks" && sport === "NBA" ? "not_collected_directly_by_policy" : "missing_scheduled_receipt"}); continue; }
        if (!cache.has(board.observedAt)) {
          if (cache.size >= 2) cache.delete(cache.keys().next().value);
          cache.set(board.observedAt, Promise.resolve().then(() => identities(board.observedAt)));
        }
        const events = await cache.get(board.observedAt);
        const input = (await historical(board.observedAt, sport)).filter(r => r.sport === sport);
        const context = await checks(archive, board, events, input);
        const rows = evaluate(board, events, [...input, ...(context.goalieHistory ?? [])], context);
        const proof = {kind: "restricted_morning_prop_evidence_v1", date, slot, sport, platform,
          observedAt: board.observedAt, sourceDigest: board.sourceDigest, rows};
        const bytes = encode(proof);
        const key = ["morning", date, slot, "prop-evidence-v1", platform.toLowerCase(), sport, sha(bytes) + ".json"].join("/");
        const derivativeDigest = await immutable(archive, key, bytes);
        slots.push({...scope, status: "restricted_audit_readback_verified", observedAt: board.observedAt,
          sourceDigest: board.sourceDigest, derivativeDigest, offers: rows.length, categories: summarize(rows)});
        packets.set(slot, proof);
      } catch (error) {
        const frame = String(error?.stack ?? "").split("\n").map(l => /\/(src|scripts|assets)\/([a-z0-9-]+\.c?js):(\d+)/.exec(l)).find(Boolean);
        slots.push({...scope, status: "board_or_evidence_readback_unverified",
          reason: auditFailures.has(error?.message) ? error.message : "context_or_archive_unverified",
          // Data-free diagnostics: error class, sanitized message, first in-repo frame.
          diagnostic: {errorClass: error?.name ?? null, message: String(error?.message ?? "").replace(/[^A-Za-z0-9 _.:()'-]/g, "").slice(0, 120), at: frame ? frame[1] + "/" + frame[2] + ":" + frame[3] : null}});
      }
    }
    let lineHistory = {status: "missing_comparable_slot"};
    if (packets.size === 2) {
      try {
        const early = packets.get("06"), later = packets.get("09");
        const {counts, changed} = movement(early.rows, later.rows);
        const bytes = encode({kind: "restricted_morning_line_history_v1", date, sport, platform,
          earlierAt: early.observedAt, laterAt: later.observedAt, earlierDigest: early.sourceDigest,
          laterDigest: later.sourceDigest, changes: changed});
        const key = ["morning", date, "prop-line-history-v1", platform.toLowerCase(), sport, sha(bytes) + ".json"].join("/");
        const derivativeDigest = await immutable(archive, key, bytes);
        lineHistory = {status: "observed_morning_movement_readback_verified", ...counts, derivativeDigest};
      } catch { lineHistory = {status: "line_history_readback_unverified"}; }
    }
    return {sport, platform, slots, lineHistory};
  })());
  return {kind: "public_morning_prop_evidence_audit_v1", date, auditAt, results,
    liveOffersQualified: 0, sportsbookQuotesVerified: 0, exactEntryPayoutsVerified: 0,
    rawRowsPublished: 0, paidRequests: 0};
}

if (require.main === module) (async () => {
  const {archive, rejections} = diagnosedArchive(process.env);
  const report = await audit(archive, new Date().toISOString());
  report.storageRejections = [...rejections.values()];
  fs.writeFileSync(process.argv[2], JSON.stringify(report) + "\n", {flag: "wx", mode: 0o600});
  console.log(JSON.stringify({kind: report.kind, date: report.date, rawRowsPublished: 0, paidRequests: 0,
    storageRejections: report.storageRejections, scopes: report.results.map(({sport, platform, slots, lineHistory}) => ({
      sport, platform, slots: slots.map(({slot, status, offers, reason, diagnostic}) => ({slot, status, offers, reason, diagnostic})), lineHistory: lineHistory.status
    }))}));
  if (report.results.some(scope => scope.slots.some(slot => slot.status === "board_or_evidence_readback_unverified") ||
      scope.lineHistory.status === "line_history_readback_unverified")) process.exitCode = 1;
})().catch(() => {
  console.error("Morning evidence audit could not use restricted storage.");
  process.exitCode = 1;
});

module.exports = {readScheduledBoard, normalize, evaluate, movement, audit, readStatuses, statusLookup};
