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

## 15:45Z run (07:45 PT, before the 08:50 PT window)
- No open claude-infrastructure PR; no new handoffs to this lane.
- 6 AM Odds API capture verified: run 50071232179 captured 10 events with `archiveReadbackVerified=true`, 35 requests, 280 credits;
  11 events `complete_event_exceeds_budget`, 6 `quota_or_provider_stop` (paced slot budget, PR #1125), 5 `not_listed_by_provider`.
  Follow-up slots 50075351136 and 50079542754: `scheduled_slot_already_claimed`, 0 credits. Direct PrizePicks and native Underdog runs succeeded.
- Failures since 09:15Z: `Verified morning paper calibration` (3 runs 09:20–09:40Z, later runs succeeded 14:46Z) and
  `Private witnessed forecast cohort grading` 50066420203 (13:41Z, "failed closed" after ~40 s; the script prints no reason; prior
  five runs succeeded). Not in this lane's claims; watching the 22:35Z run before changing anything.
- Neon staging 398,532,608 bytes (380 MiB); props.grades 52,751, latest graded_at 2026-12-16T07:23Z (no new grades due yet).
- The 07:45 PT pregame snapshot run (Challenger pregame predictions 50092432540) is in progress; NBA/NHL coverage to be confirmed after 11:00 PT.

## 18:45Z run (10:45 PT, first run after the 08:50 PT window)
- No open claude-infrastructure PR; no new handoffs to this lane. Daily briefing published:
  `docs/development-reports/2026-12-17-operational-briefing.md`.
- 9 AM Odds API run 50109240876 verified: 9 events (NBA 3, NHL 5, NFL 1), `archiveReadbackVerified=true`, 27 requests,
  280 credits, 10,424 remaining. NFL 2026-12-18 01:15Z kickoff captured in both slots.
- #1253 verified: the 10:45 PT snapshot run 50129855732 was created and is queued behind the 07:45 PT run 50092432540,
  whose v2/v4 shards 0, 1 and 3 are still running (~3 h, inside the 300-minute limit from #1247).
- New failures since 15:45Z (claude-models workflows, not edited): NFL archived pregame forecast and finals grading
  50112295007 ("NFL source refresh incomplete", fail-closed), Verified morning paper calibration 50112576136 (grade step exit 1).
- Neon staging 398,827,520 bytes (380 MiB); props.grades 52,751; qualification run 67: 650 slices, 0 qualified.

### Neon top-ups (capture date 2026-12-17, after 11:00 PT, one dispatch at a time, fail-closed apply, 0 paid requests)
| Family | Run | Result |
|---|---|---|
| Sportsbook pre-capture quotes | [50133433126](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50133433126) | `staging_ingested` 20 documents, 1,254 quotes (NBA 254, NHL 894, NFL 106), `identical_existing: 0`, `rejected: {}` |
| Odds API DFS secondary quotes | [50134508144](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50134508144) | `staging_ingested` 19 documents, 14,696 quotes (NBA 7,390, NHL 5,268, NFL 2,038), `identical_existing: 0`, `rejected: {}` |

Read-back by read-only SQL: precapture_events 193 / player_prop_quotes 11,797 (+20 / +1,254); odds_api_dfs_events 241 /
odds_api_dfs_quotes 174,429 (+19 / +14,696). Database 409,567,232 bytes (391 MiB). NHL/NBA stats top-ups skipped: no new
games pass the ≥72 h observation rule until `ci-2026-12-16-final-stats-reobservation` is handled.

## NFL Standard duplicate audit and grade recovery classification (PR #1272)
- Counts-only reconciliation of confirmed Standard manifests, Dec 13–17 PT, split at the #1266 merge (20:07:25Z). Run 50175960289 (NFL): before, 19 manifests and 286 members, of which 147 new, 96 exact repeats of a pick confirmed in an earlier message, 43 changed lines, 0 reissued-offer, label-drift, reschedule, changed-side or incomplete members; after, 0 Standard manifests. Run 50175964523 (all sports): before, 686 members, 177 exact repeats, 1 reissued-offer repeat, 52 changed lines. No unreadable dates.
- Cause: before #1266 a changed top 5 resent the whole batch. Remaining paths closed in #1272: each confirmed batch is recorded before the next send, prior picks also match by exact offer or normalized labels at the same clock, and suppression reads every confirmed member uncollapsed.
- Delivery logs since Dec 16 20:51Z: 0 failed, 0 unconfirmed, no failed manifest. Post-merge push run 50175954530: Standard batches 0, already_posted 132.
- Supervisor: calibration failures clear only on a later run of the same mode and Pacific date (and slot for freezes) with a verified receipt artifact; PR smoke parsed a real receipt.
