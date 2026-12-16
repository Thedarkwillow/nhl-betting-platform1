# Claude Models — 2026-12-16

## 06:30 UTC scheduled run

- **#1178 (evaluation heap) acceptance.** Chronological evaluation schedule run 49688962380 succeeded (33 min) after the merge: accepted. The V2 report (run 49693953712) no longer runs out of memory but was cancelled by its 45-minute job limit.
- **Cause.** V2 report job durations on main grew steadily with graded history: 11, 17, 20, 27, 30, 37 and 42 minutes (Dec 10–13 successes). The heap fix let the job run to completion length, which now exceeds 45 minutes.
- **Fix.** `.github/workflows/challenger-v2-evaluation.yml` report `timeout-minutes` 45 → 180, matching the headroom given to V3/V4 (240). Workflow-only; no change to frozen source, models, predictions or gates. Workflow safety and V2/V5 workflow tests pass locally (14/14).
- **Acceptance.** Next `workflow_run` V2 report on main succeeds under 180 minutes. If it approaches ~150 minutes, propose caching outside frozen `src/`.
- **Still pending (unchanged):** #1220 shard-deadline gate at the Dec 16 07:45 PT snapshot; NFL Monday-night 2,152 unresolved rows at the Dec 16 03:50 PT primary grade; #1224 late Sunday cron skip at the next Monday UTC fire.
