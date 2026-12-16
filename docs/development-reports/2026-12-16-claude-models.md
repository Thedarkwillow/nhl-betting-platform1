# Claude Models — 2026-12-16

## 06:30 UTC scheduled run

- **#1178 (evaluation heap) acceptance.** Chronological evaluation schedule run 49688962380 succeeded (33 min) after the merge: accepted. The V2 report (run 49693953712) no longer runs out of memory but was cancelled by its 45-minute job limit.
- **Cause.** V2 report job durations on main grew steadily with graded history: 11, 17, 20, 27, 30, 37 and 42 minutes (Dec 10–13 successes). The heap fix let the job run to completion length, which now exceeds 45 minutes.
- **Fix.** `.github/workflows/challenger-v2-evaluation.yml` report `timeout-minutes` 45 → 180, matching the headroom given to V3/V4 (240). Workflow-only; no change to frozen source, models, predictions or gates. Workflow safety and V2/V5 workflow tests pass locally (14/14).
- **Acceptance.** Next `workflow_run` V2 report on main succeeds under 180 minutes. If it approaches ~150 minutes, propose caching outside frozen `src/`.
- **Still pending (unchanged):** #1220 shard-deadline gate at the Dec 16 07:45 PT snapshot; NFL Monday-night 2,152 unresolved rows at the Dec 16 03:50 PT primary grade; #1224 late Sunday cron skip at the next Monday UTC fire.

## 09:30 UTC (01:30 PT) scheduled run: V4 evaluation report runtime

- Finding: `challenger-v4-evaluation.yml` report job was cancelled at its 240-min limit on every full run since Dec 14
  (49282794762, 49425297263, 49545831467, 49721747382). Last full report: Dec 13 12:55 UTC (run 49112179200, 237 min).
- Stage timings from job logs: read_grades 139 s (1,266,986 graded rows, 59 docs), finals 117 s, special teams 46 s,
  NBA context 36 s, NFL context 16 s; the evaluate stage took 12,612 s on Dec 12 and 13,911 s on Dec 13 and now exceeds 14,000 s.
- The evaluate stage is frozen code (src/challenger-v4-evaluation.cjs plus frozen V1-V4 modules), so the repair is workflow-only:
  timeout 240 -> 355 min and a step that holds the publish push until any protected capture window has ended.
- Acceptance: the next workflow_run V4 report on main completes and publishes outside protected windows.
- Outstanding: evaluate time grows with graded history; within about a week it may pass 355 min. A durable fix splits the
  development and reserve evaluations into separate jobs, which needs a non-frozen wrapper or an owner decision.
- Still pending from earlier runs: V2 report acceptance under 180 min (#1237), Dec 16 07:45 PT snapshot shard acceptance (#1220).
