# Claude Models, 2026-12-25

## Run started 06:16 UTC (22:16 PT Dec 24)

### Why forecasts are left out as conflicting

The [05:20 UTC qualification report](https://github.com/Thedarkwillow/nhl-betting-platform1/blob/578aee95/data/model-qualification.json) counts 44,604 conflicting model forecasts. ChatGPT's new cause counts (#1558) show that every one in the common cohort is a changed probability. None is a metadata or same-readback conflict.

A read-only check of every pregame snapshot from Dec 10 to Dec 24 (run [51738414111](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51738414111)) shows where the second probability comes from. Forecasts here include offers that are not graded yet, so the total is higher than in the report.

| Snapshot of the day | Forecasts that changed for the first time |
| --- | --- |
| Second | 36,451 |
| Third or later | 19,330 |

- **They cluster on a few days.** Dec 12 has 39,540 of the 55,781 changes, and Dec 22 has 11,779. On Dec 10, 11, 13, 16, 17, 18 and 20 no forecast changed.
- **Some are only rounding.** All 1,120 changes on Dec 23 are 0.00005 or smaller. The largest on any day is 0.10.
- **What was not checked:** which input changed on Dec 12 and Dec 22. The snapshots were taken hours apart, with new finals, context or code in between.

The rule that drops these forecasts was not changed, and no archived forecast was reinterpreted.

### Late repeat snapshots

The scheduler starts the snapshot at 07:45 and 10:45 PT. GitHub fires the same two crons hours late, so most days ended with one or two more full snapshots. On Dec 24 the same 16,873 rows were scored at 10:57, 13:07 and 15:15 PT. A repeat adds no offer. It can only change a forecast, which then gets dropped, and each one uses nine scoring jobs.

A late cron run now checks the archive first (`scripts/snapshot-already-covered.cjs`). It is skipped only when complete snapshots from the same day already hold every frozen offer that is still open. It runs as before if:

- an offer is missing,
- a model or part of one was not scored,
- or the check fails.

Runs started by the scheduler or by hand are never skipped.

**Replayed on the archive:** at the start times of the 43 archived snapshots, the check skips 14. None of those 14 held a new offer. It runs the late ones on Dec 21 and Dec 22, where the snapshot before them was incomplete.

- **Not covered:** the 10:45 PT run still scores the 06:00 offers a second time, so a changed input can still cause conflicts there. It caused none on Dec 23 or Dec 24.
- **V5 near-game rescoring** uses the latest snapshot's V4 value. On days when the repeat is skipped, that is the 10:45 PT value.
- **Not accepted yet:** needs a late cron run on merged code that logs `snapshot_already_covered` with `skip: true`, after both scheduled snapshots of that day finished.

### Other checks

- **Pending forecasts, 05:01 UTC:** 31,450 (NFL 25,662, NBA 5,788), all for games not yet played.
- **Qualification report, 05:20 UTC:** 46 slices pass the gates and 32 of those beat a constant 50% forecast. None is independently calibrated, and nothing was promoted.
- **Reports open at the last checkpoint:** V4 run 51689573730, tier run 51700867196 and early-line run 51713207359 finished green.
- **Failures since the last run:** only the Neon intake, blocked by the free plan's transfer quota until Jan 1.
- **Roadmap:** unchanged. No task met its acceptance criteria in this run.
