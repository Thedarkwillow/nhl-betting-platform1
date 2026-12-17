# 2026-12-17 claude-infrastructure

## 08:45Z run (00:45 PT Dec 17, outside protected windows)

### Findings
- No open claude-infrastructure PR at start; #1253 (snapshot tick queue) merged 01:54Z. No new handoffs to this lane.
- Failures since 01:40Z, all one-offs with later successful runs:
  - `Restricted props Neon staging intake` 49999143058 (07:15Z): `props_batch_failed` / `unclassified` in the batch build; next run 50007687781 (08:12Z) succeeded.
  - `Full-context challenger v4 evaluation` 49996112940 (06:55Z): `challenger_v4_failed` / `terminated` (network fetch terminated); claude-models script, not edited.
  - `Refresh allowlisted NHL public research rankings` 49955777863 (02:02Z): four later runs succeeded.
- Cancelled `Early-line forecasts` dispatches every 15 min are concurrency supersessions.

### Props grade stall (new)
- Every props intake since 13:07Z Dec 16 built exactly 101,216 grades and inserted 0 (verified prior receipts 96,355, quarantined `{}`),
  while settlement documents grew from 101 to 114 and snapshot documents from 16 to 18.
- The Dec 16 intraday settlement (`paper_intraday_grading_evaluated`, graded 07:31Z Dec 17) resolved 23,746 of 39,718 rows
  (NBA resolvable 18,032, NHL 5,714; NFL all future games).
- Read-only SQL: Dec 16 snapshot documents (07:29Z, 22:47Z, 03:48Z) hold 5,746 / 8,003 / 8,003 offers with 0 grades;
  latest `props.grades.graded_at` 2026-12-16T07:23Z; grades 52,751; 63 qualification runs; database 397,795,328 bytes (379 MiB).
- PR #1258: counts-only diagnostics in `scripts/neon-props-batch.cjs` (`counts.ungraded`, `counts.recentSettlements`). No change to
  batch contents, inserter, triggers or the settled rule. FYI handoff `ci-2026-12-17-props-grade-stall` to claude-models.

### Next
- Merge #1258 after checks, dispatch one props intake, read the diagnostics and fix the cause.
- After 11:00 PT: sportsbook families for capture date 2026-12-17, NHL/NBA top-ups; daily briefing in the 10:40–13:40 PT run.

## 09:15Z follow-up: not a writer stall
- #1258 merged 08:58Z (all checks passed). Intake 50015449766 on b9d8017d: `props_written_staging`, 0 new rows, quarantined `{}`.
- `counts.ungraded`: `2026-12-16.json:pending` 20,123, `2026-12-17-intraday-0030.json:pending` 16,006, `2026-12-16.json:tie` 232.
- Read-only SQL by snapshot, sport and platform: the Dec 16 snapshot documents (07:29Z, 22:47Z, 03:48Z) contain only NFL week 15 offers
  (kickoffs 2026-12-18..22) and 53 NHL offers for 2026-12-18, all future. The Dec 15 snapshots' NBA/NHL offers are graded 95–99%
  (for example 18:48Z: NBA PrizePicks 2,349/2,456, NHL PrizePicks 3,346/3,388). The 0 new grades are correct.
- Real gap (upstream, already addressed by #1253): no pregame V1–V5 snapshot predictions exist for the Dec 16 NBA/NHL slate, because the
  07:45 PT run was cancelled after six hours and no 10:45 PT run was created.
- Minor: 232 offers carry the grader's `tie` outcome (actual equals line). The batch accepts only `push`, so these stay ungraded. Left
  unchanged for now; any mapping needs a reviewed change.
- Handoff `ci-2026-12-17-props-grade-stall` closed (no action needed from claude-models). Database 397,795,328 bytes (379 MiB).
