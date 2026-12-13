"use strict";
// CI only: builds a synthetic restricted props batch with the real scripts/neon-props-batch.cjs buildBatch, for
// checks/props_writer_local.py on a disposable PostgreSQL. Synthetic identities only; no archive or provider access.
// Usage: node checks/props_batch_fixture.cjs /tmp/props_batch_fixture.json
const fs = require("node:fs"), path = require("node:path");
const { buildBatch } = require(path.join(__dirname, "..", "..", "..", "scripts", "neon-props-batch.cjs"));
const out = process.argv[2];
if (!/^\/tmp\//.test(out ?? "")) throw Error("fixture_must_stay_in_tmp");
const day = "2026-12-11", asOf = "2026-12-11T14:00:00Z";
const snap = {
  kind: "restricted_challenger_pregame_v1", key: `morning/challenger-pregame-v1/${day}/07-dddddddddddddddd.json`,
  indexKey: `morning/challenger-pregame-v1/${day}/index/0.json`, indexDigest: "c".repeat(64), digest: "d".repeat(64),
  startedAt: "2026-12-11T15:45:00Z", completedAt: "2026-12-11T16:35:00Z", readbackAt: "2026-12-11T16:40:00Z",
  revisions: { v1: "bfc753a139e7ba6e", v2: "137b7706d58d6b6d", v3: "15388355475c7ef7", v4: "62d35e5e7dc4b7cc" }, v5: { revision: "0123456789abcdef" },
  rows: ["a", "b", "c"].map((id) => ({ platform: "PrizePicks", sport: "NHL", market: "sog", line: 2.5, tier: "goblin", offerId: "fixture-" + id, asOf,
    startAt: "2026-12-12T00:00:00Z", pHigher: { v1: 0.6, v2: 0.55, v3: 0.58, v4: 0.61, v5: 0.62 } })),
};
const outcomes = { a: ["higher", 4], b: ["pending", null], c: ["lower", 1] };
const settled = new Map(Object.entries(outcomes).map(([id, [outcome, actual]]) => [JSON.stringify(["PrizePicks", "fixture-" + id, asOf]), {
  r: { platform: "PrizePicks", offerId: "fixture-" + id, asOf, market: "sog", line: 2.5, eventId: 1, playerId: 2, outcome, actual },
  key: `morning/paper-cal-v1/assessments/${day}.json`, digest: "e".repeat(64), at: "2026-12-12T06:00:00Z" }]));
const qualification = { kind: "public_model_qualification_v1", generatedAt: "2026-12-12T12:10:00Z", rule: "fixture", slices: [
  { model: "v1", modelRevision: "bfc753a139e7ba6e", platform: "PrizePicks", sport: "NHL", tier: "goblin", market: "sog", slates: 1, rows: 2,
    brier: 0.2, historicalBrier: 0.25, calibrationError: 0.1, brierDiffVsHistorical: null, qualified: false }] };
const batch = buildBatch({ snaps: [snap], settled, qualification, qualificationSha: "f".repeat(64), generatedAt: "2026-12-12T12:15:00Z" });
if (batch.counts.offers !== 3 || batch.counts.predictions !== 15 || batch.counts.grades !== 2) throw Error("fixture_counts_unexpected");
fs.writeFileSync(out, JSON.stringify(batch));
console.log(JSON.stringify({ status: "props_batch_fixture_built", ...batch.counts }));
