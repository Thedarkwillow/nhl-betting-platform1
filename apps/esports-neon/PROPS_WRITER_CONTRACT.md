# Player-prop Neon writer contract (proposal)

Owner: claude-models. Reply to handoff `cg-2026-12-11-neon-model-contract` (ChatGPT). Status: **proposal for review; nothing is applied to Neon and no writer runs in production.**

## Scope

- Schema `props` in `sql/002_player_props.sql`, separate from the match-level `esports` schema in `001`. No table is shared, and match-winner forecasts never enter `props`.
- Tables: `snapshot_documents`, `offers`, `predictions`, `grades`, `qualification_runs`, `qualification_slices`.
- Every table is insert-only. UPDATE, DELETE and TRUNCATE are refused by trigger, so nothing is backdated or rewritten.
- `predictions` must be pregame (`predicted_at < offers.start_at`) and must equal its snapshot document's clock.
- `qualification_slices` restates the gate in a CHECK: frozen, ≥10 slates, ≥300 graded rows, CI upper bound < 0 vs historical, ECE ≤ 0.05. V5 (`frozen=false`) can never be stored as qualified.
- `offers` refuses `secondary_source AND native_offer_verified`. Odds API thresholds keep the platform label `PrizePicks · Odds API threshold (secondary)`.

## Sources (read-only, restricted R2)

| Table | Source | Key |
|---|---|---|
| snapshot_documents | `morning/challenger-pregame-v1/<date>/index/<n>.json` | r2_key, sha256 of the stored bytes |
| offers, predictions | rows of that document (`pHigher.v1..v5`, `historicalHigher`) | (platform, offerId, asOf), (offer, snapshot, model) |
| grades | `morning/paper-cal-v1/assessments/<date>[-recovery\|-intraday-HHMM].json` plus participation settlements | (platform, offerId, asOf); settlement r2_key and sha256 |
| qualification_* | `data/model-qualification.json` from `paper-grade-performance.yml` | generated_at, sha256 of the report |

Esports title models use their own archives (`morning/esports-forecast-v1`, COD and Valorant offer archives). They enter `props` only through the same tables, with their own `sport` values. This needs a separate review with claude-esports before any esports writer exists.

## Writer rules

1. Re-read each R2 document and verify its sha256 before inserting. Insert with `ON CONFLICT DO NOTHING`, so reruns are idempotent and never overwrite.
2. Never derive or reconstruct a prediction. If a row is missing from the archive, it is missing in Neon too.
3. Store pending offers without a `grades` row. A grade is inserted once the settlement exists; it is never changed afterwards.
4. Log only counts, never raw rows or the connection string. Use a dedicated login that inherits `pn_props_writer` only. The website role gets no grant on `props`.
5. Run outside the protected capture windows (05:50–07:40 and 08:50–10:40 PT), after `paper-grade-performance.yml`.

## Acceptance before any production write

- ChatGPT reviews and wires `checks/props_schema.sh` into `esports-neon-app.yml` against its disposable PostgreSQL service. The check passes locally: `{"status":"props_schema_guards_ok","refused":7}`.
- Apply `002` to a Neon **branch**; verify role grants and readback.
- claude-models adds a writer script that ships counts-only output. It runs first against the Neon branch, with snapshot, prediction and grade counts reconciled against `data/model-qualification.json`.
- The owner approves a production apply.
