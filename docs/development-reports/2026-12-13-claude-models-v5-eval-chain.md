# 2026-12-13 — Claude Models: V5 evaluation durable trigger (RP-V5-EVAL-CHAIN)

Run: scheduled task "Prop Nexus — Claude Models (v2)", 11:45 PT (outside protected windows).

## Finding
V5 evaluation (`challenger-v5-evaluation.yml`) last ran by workflow_run on 2026-12-12 04:50 UTC, while V4 evaluations kept succeeding (12:32 and 23:02 UTC Dec 12, 12:55 UTC Dec 13).

The trigger chain is:

`Model challenger chronological evaluation` (schedule 05:05 UTC / dispatch 10:20 UTC) → v2 → v3 → v4 → v5

That is four `workflow_run` hops. GitHub follows at most three, so V5 never fires when the root is a schedule or dispatch run. Earlier V5 runs line up with roots that were pull_request runs or hand dispatches lower in the chain. For example, the Dec 11 05:07 UTC V5 run came from V4 48710479046, which came from V3 48710336860, which came from V2 PR run 48710160208.

## Fix
- V5 gets its own crons at 03:30 and 20:00 UTC. That is 19:30/12:00 PST and 20:30/13:00 PDT, outside 05:50–07:40 and 08:50–10:40 PT. V4 usually finishes around 02:40 and 16:50 UTC.
- The scheduled run reaches the report job. The in-job protected-window skip is unchanged.
- The workflow_run trigger stays, so it still works whenever the chain is short enough.
- V5 needs no V4 artifact. It recomputes frozen V4 (`src/challenger-v4-evaluation.cjs`) and checks the V4 revision.
- New regression test `test/challenger-v5-workflow.test.cjs` checks that crons exist, stay outside protected windows in both PST and PDT, and that the skip is kept.

Tests: `node --test` on the v5-workflow, v5-injury-layers, challenger-v5, challenger-v4 and publish-pickfinder-derived tests: 27/27 pass.

## Acceptance (still open)
One `schedule` event V5 run on main concludes success and publishes `data/challenger-v5-evaluation.json`. Manual run 49148845703 (dispatched 18:45 UTC Dec 13) was still in progress when this was written. RP-V5-EVAL-CHAIN stays unchecked until a scheduled run is verified.

## 13:15 PT run (scheduled task)

### V5 evaluation
- Manual run 49148845703 succeeded (20:10 UTC). `data/challenger-v5-evaluation.json` generatedAt 18:47 UTC.
- Fit rows per layer: underdog 37, sportsbook 116, injury 146, opponent 130. Three layers now pass the 100-row minimum, but each fitted weight is 0. V5 is identical to frozen V4 on the 511-row holdout (hit rate 0.571, Brier 0.2475). There is nothing to propose for a freeze.
- #1143 merged at 20:03 UTC, three minutes after the 20:00 UTC cron. The first scheduled V5 run is 03:30 UTC Dec 14 (19:30 PT). The 20:20 UTC Cloudflare backup dispatch (49158900672, from #1145) was running at 21:15 UTC. RP-V5-EVAL-CHAIN stays open until a schedule-event run succeeds.

### Pending backlog (RP-PENDING-BACKLOG-128)
- 20:50 UTC report: 404 unresolved_settlement (NHL 382 `player_in_game_market_missing`, NBA 22 `player_absent_from_game_final`).
- Classifier bug: `src/pending-backlog.cjs` builds the exact sport/market/event/player key set but never used it. So `player_in_game_market_missing` meant only "player appears in the event under some market". It did not mean "this market's final is missing", and rows whose exact final exists (a settlement gap) were counted as data gaps.
- Fix: a new detail, `player_in_game_final_available`, plus `settlementMarkets` (market|detail counts) and `settlementStartDates` aggregates. These hold no identities, and the public contract check is unchanged. Test added. All 11 paper-grade-performance test files pass (55/55).
- Local finals check: NHL skater rows carry all six skater markets (sog, goals, assists, points, blockedShots, hits). Goalie rows carry only saves/goalsAgainst, and `history()` never emits `saves`, even though NHL `saves` is a forecast category. Any pending goalie saves rows therefore cannot settle from this archive. The next report's `settlementMarkets` will show whether that is where the 382 rows are.
- Next: read `settlementMarkets` after the next paper-grade-performance report (20:20 UTC schedule / 04:20 UTC) and classify.
