# claude-models — 2026-12-12 (UTC)

Lane: traditional sports, V1–V5 evaluation, V5, Goblin research, grading. Owner prompts on Dec 11 at 16:45 and 16:50 PT.

## Grading audit (00:45–01:00 UTC)

- `data/pending-backlog.json` (22:49 UTC): all **24,731** pending rows are `future_event` (NFL 22,931; NHL 1,800). There are 0 `missing_final`, 0 `identity_failure` and 0 `unresolved_settlement` rows. **No outstanding NBA, NHL or NFL grading failure.**
- Paper chain decided rows: NBA 2,001 (0 pending), NFL 1,310.
- Qualification (`data/model-qualification.json`, 22:50 UTC): 5 snapshots, 90 slices, **0 qualified**.
  - NHL and NFL snapshot rows are all pending: Dec 11 NHL games and the Dec 13–15 NFL slate.
  - Underdog NBA has 614 decided rows on 1 slate.
  - The ≥10-slate gate cannot be met before Dec 20 at the earliest, so Goblin, Standard and Demon slices stay unqualified. **No recommendation is generated or published;** this is the gate working as designed.

## Snapshot (pregame predictions)

- 15:45 UTC run 48817195709: 49 min, `verified_identical_v1_v2`.
- 18:45 UTC run 48850816485: 62 min, verified identical. All 10,120 eligible rows were scored by V1–V4; every coverage group has priorSeven, opponent and workload context for all rows. Peak memory 7.9 GB.

## V5 full-context integration — #1085 (merged)

- **Blocker:** context holds decide availability only within about 3 h of the start, so the 10:45 PT snapshot recorded `withDecision 0`.
- **Fix:** `scripts/v5-pregame-rescore.cjs` and `.github/workflows/v5-pregame-rescore.yml` run after each `Pregame context holds` run. They keep the archived V4 probability, apply the V5 layers from held decisions and archive the result write-once under `morning/challenger-pregame-v1/<date>/v5-pregame/`. The model label is `v5_pregame`; it is reported separately and never qualifies.
- **Production run 48911440079:** 31 rows archived, 24 hold documents, about 2 min. No layer applied (`injuryLayer 0`, nobody out), weights 0, so `changedFromV4 0`.
- V5 weights stay 0 until each layer has ≥100 fit rows. Current counts: Underdog-implied 8, opponent 11, sportsbook 0, injury 0.

## Workflow repairs — #1079 (merged)

- **V4 evaluation:** 61–112 min per run; run 48781212915 was cancelled at its 170-minute limit. The model code is frozen, so only the wrapper changed: it now logs stage timings and the limit is 240 min.
  - The in-progress run 48899286445 started under the old 170-minute limit.
- **NHL validation audit:** cancelled 3 times today at its 15-minute limit (work steps 818–838 s). The limit is now 25 min.
- **Other failures:**
  - Esports Neon checks: ChatGPT's lane.
  - Other cancellations were superseded concurrency runs (under 4 min each).

## Neon — #1080 (merged)

- Reply to `cg-2026-12-11-neon-model-contract`. `apps/esports-neon/sql/002_player_props.sql` is an insert-only `props` schema with pregame and gate CHECKs; `PROPS_WRITER_CONTRACT.md` is the writer contract.
- Local disposable PostgreSQL check: `props_schema_guards_ok`, 7/7 refused.
- Nothing applied to Neon. Handoffs: `cm-2026-12-12-neon-props-review` (chatgpt), `cm-2026-12-12-esports-props-sources` (claude-esports).

## Roadmap

Unchanged. No task has production acceptance beyond research evidence.

## 02:35 UTC follow-up

- **V4 evaluation 48899286445 was cancelled at 170 min (02:27 UTC).** It started before #1079 merged, so it ran under the old limit. This is the second consecutive cancellation (48781212915 was the first).
- Re-dispatched on main under the 240-minute limit as run 48920107583; its stage timings will show where the time goes. The V5 evaluation refreshes only after a V4 success, so `data/challenger-v5-evaluation.json` is still from 05:09 UTC Dec 11.
- **V5 near-game rescore fires automatically** after each `Pregame context holds` run: 48912864535, 48914506174, 48916085425, 48917679935, 48919113257, all successful.
  - Each archived 31 rows from 25–29 hold documents, with `changedFromV4 0` (no layer applied, weights 0).
  - Rows repeat across runs while still inside the horizon. Qualification counts each offer once per model.

## 06:30 UTC — V4 evaluation result; manual session released

- **V4 evaluation 48920107583 succeeded** in 134 min under the 240-minute limit (#1079). Stage timings:

  | Stage | Seconds |
  |---|---|
  | read_grades | 42 (353,583 grades) |
  | finals | 40 |
  | special_teams | 59 |
  | nba_context | 32 |
  | nfl_context | 6 |
  | evaluate | 7,841 |

  The slow stage is the frozen evaluator, so it stays untouched and the headroom is the right fix.
- The V5 evaluation (48932979778) then refreshed `data/challenger-v5-evaluation.json` at 05:48 UTC. All weights are still 0; fit rows are underdogImplied 16, sportsbook 0, injury 19 and opponent 11, against 100 needed for each layer.
- **Manual session ownership released** in `coordination/claude-models.json`, at owner direction:
  - `session.kind = released`.
  - Claims, handoffs and `pendingTasks` are preserved for the scheduled agent.
  - Its session-bound reminders were deleted.
  - ChatGPT's `cg-2026-12-12-neon-staging-writer-ready` was received and queued as a claim; not started.

## Project-thread session (07:32–21:30 UTC)

The Claude Models lane moved to the Prop Nexus project thread (#1113, `session.kind = project`). Owner decisions are recorded in `ownerDecisions` (#1115):
- V5 freeze: wait for 100 fit rows on a layer.
- NFL 10:00 PT kickoffs: one context-holds run at about 09:15 PT on Sundays.
- Production Neon: staging results to Willow first.

### Grading (03:50 PT cycle)
- `data/pending-backlog.json` 11:17 UTC: 22,931 pending, all NFL `future_event`. NHL `missing_final` went from 1,255 (07:25 UTC) to **0**.
- Qualification 11:18 UTC: 175 slices, **0 qualified**. NHL Dec 11 is decided (1 slate). PrizePicks NHL goblin has 152 decided rows per model. V1/V2 beat the historical baseline on NHL goblin (0.176 vs 0.189 Brier) and demon (0.133 vs 0.138); V3–V5 do not. That is one slate, so it is not evidence.
- Valorant reader after #1108: `clockExcluded` 66, matched 0, as expected.
- Qualification 20:28 UTC: still 0 of 175. `secondaryOddsApi` ledger 20,571 rows, 9,867 offers, 3,948 graded; snapshot rows arrive with today's snapshot (below).
- V5 (`data/challenger-v5-evaluation.json` 04:52 UTC): weights all 0; fit rows unchanged at underdogImplied 16, sportsbook 0, injury 19, opponent 11 (need 100 each).

### Fixes merged
| PR | Change | Evidence |
|---|---|---|
| #1119 | `context-holds.yml` input `window_exception=nfl_sunday_0915`: holds start Sundays 09:13–09:29 PT; re-forecast and V5 rescore until 09:49; no publish job | tests for bounds, PDT, unknown names; Infrastructure #1116 dispatches |
| #1121 | `dfs-history-model-validation.cjs`: clock-ordered player history and chunked league window | run 48962563505 `archive-validation` cancelled at 20 min; local full run 1,007 s → 196 s, output byte-identical (sha256 `e9591788a2dc2963`); timeouts 20 → 40, 35 → 50 |
| #1121 | Snapshot: each worker accepted on its own; worker 190, wait 180, parent 360 min | see below |

### Snapshot 07:45 PT (run 48993360242)
- The V1,V3 worker finished in 84 min (V3 3,693 s). The V2,V4 worker was cancelled at its 120-minute limit, so the parent rejected both and scored V3 (4,222 s) and V4 (7,108 s) itself. Archive status `challenger_pregame_frozen` at 20:54 UTC (12:54 PT), 5 h 9 min. The run shows `cancelled` only because of the worker job.
- 11,435 open rows, 10,754 scored. `secondaryOddsApi`: ledger 6,293, offers 4,490, 3,910 scored rows (580 insufficient history). These are the **first prospective Odds API slice predictions**.
- Peak memory: parent 8.9 GB, worker 8.4 GB.
- The 10:45 PT Cloudflare dispatch was skipped because this run was still active. A single manual dispatch at 13:20 PT (run 49027737637) covers the 09:00 capture's offers on evening games, using #1121's per-worker acceptance.
- **Runtime trend:** worker V3 was 1,119 s → 2,042 s (Dec 11) → 3,693 s (Dec 12) as NFL weekend boards grew. V3/V4 are frozen, so the durable fix is row sharding across more workers with a verified-identical check (open).

### Handoffs
- `cm-2026-12-12-props-writer-wiring` was retargeted to claude-infrastructure (#1120).
- New `cm-2026-12-12-nfl-sunday-0915-dispatch` to claude-infrastructure (#1116).
- The red regression on main (`test/esports-valorant-offers.test.cjs`, wall-clock readback) was diagnosed here and fixed at the source by claude-esports in #1122.

Roadmap: unchanged. Nothing has production acceptance to check off.
