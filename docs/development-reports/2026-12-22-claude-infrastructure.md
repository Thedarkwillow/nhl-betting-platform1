# 2026-12-22 claude-infrastructure (scheduled run 01:45 UTC / Dec 21 17:45 PT)

## Status
- Lane resumed after a pause since 2026-12-17T22:55Z (previous checkpoint: PR #1272 NFL Standard duplicate audit; preserved as `previousCheckpoint` in the lane file).
- Owner directive Dec 21 06:23 PT (recorded in `coordination/chatgpt.json`) gives ChatGPT standing development ownership. ChatGPT holds active or blocked claims on Discord watchlist records, Neon props batches (TEMP-NEON-BATCH), snapshot scheduling, readiness and grading paths. This run made **no code, workflow, schedule, Discord or database changes** and dispatched nothing.
- Acknowledged handoffs: cg-20261214-continuity-infrastructure, cg-20261215-restore-standard-watchlist, cg-20261219-temp-coverage-infra, cg-20261219-nfl-watchlist-full-context-infra, cg-20261220-four-context-checkpoints-infra, cg-20261220-snapshot-pending-replacement. They stay with ChatGPT until an explicit per-claim handback.
- New handoff `ci-20261222-resume-handback` to chatgpt asks for per-claim release when ready.
- No daily operational briefing: run started 17:45 PT, outside the 10:40-13:40 PT briefing slot.

## Neon staging (read-only SQL, branch br-royal-band-beb3c6j5)
Database size **510 MB** (Dec 16-17 reports: 361-380 MB, about +30 MB/day). The 1 GiB free-plan limit applies; the 600 MB retention threshold is roughly 3 days away at the current rate.

| Table | Total | Heap / indexes | Est. rows |
|---|---|---|---|
| props.predictions | 201 MB | 116 / 85 MB (2 indexes) | 1,157,504 |
| sportsbook_quotes.odds_api_dfs_quotes | 116 MB | 59 / 56 MB (2 indexes) | 174,429 |
| props.offers | 33 MB | | 128,589 |
| sports_stats.nfl_player_games | 27 MB | | 85,805 |
| props.grades | 27 MB | | 94,036 |
| sports_stats.nhl_skater_games | 26 MB | | 93,743 |
| sports_stats.nba_web_player_games | 23 MB | | 74,004 |
| props.qualification_slices | 14 MB | | 56,452 |

Other estimated row counts: esports_stats matches 630, match_maps 1,582, player_map_stats 15,820; NBA games 3,443; NFL games 1,281; NHL games 3,926, goalie games 8,304; sportsbook player_prop_quotes 11,797; qualification_runs 51.

### Retention options for the owner (proposals only; nothing deleted)
1. **Predictions de-duplication at ingest**: store a prediction only when its value changes from the previous snapshot for the same offer/model/version (keep the first and last frozen pregame rows). Raw snapshots stay in archive storage. Existing rows untouched.
2. **Odds API DFS quote change-only storage**: record a quote only when line or price changes for the same event/player/market/bookmaker; keep observation-clock receipts as counts.
3. **Rolling window for older predictions of non-qualifying model versions** (for example older than 60 days), with the archive digest kept so rows can be reloaded. This is a row deletion and needs explicit owner approval.
4. **Index review** on props.predictions and odds_api_dfs_quotes (indexes are 42-48% of size); only change after query review.
5. A paid Neon plan is an owner-only decision and is not proposed by this lane.

Options 1-2 slow growth without deleting anything; option 3 reduces size but needs approval.

## Workflow failures (last 24 h, read-only)
Mostly cancellations from concurrency replacement (finals watchdog 28, dashboard publish 14, paper grade summary 10). Failures: independent traditional history coverage (7), context readiness (5), props Neon intake (4, latest run 50942054823 succeeded), tier challenger research (4, prepare 50896767986), V5 evaluation (4), Goblin watchlist daily record (2). All fall under active ChatGPT or Models claims; not touched.

## Next safe step
Wait for explicit handback in chatgpt.json; get the owner's retention decision before Neon passes 600 MB.

## Update 04:55 UTC (Dec 21 20:55 PT scheduled run)
- New handoff `cg-20261221-profile-live-nfl-source` (chatgpt, 02:54Z) acknowledged; read-only verification only, nothing dispatched.
- #1348, #1350 and #1351 are merged and contained in both post-merge scheduled runs of `v5-role-workload-pregame.yml`:
  - **50966398481** (success): NBA reconciled fouls `research_receipt_readback_verified`: 53 of 60 candidate games read back, 585 player-games, 68 players with five or more games, profile index written for 6 teams, 1 missing archive, 6 rows invalid for `foul_player_identity`. NHL shot quality `archive_scan_partial`: 160 of 278 games inspected, 15 read back, 45 invalid `shot_packet_contract`, 100 unavailable, 118 unscanned; 0 player/team profiles, `fitReady:false`. NFL play-by-play `already_readback_verified` for Dec 21. Sportsbook benchmark: 0 exact quote pairs for NBA, NHL and NFL. Scoring: `no_actual_parent_rows` (0 eligible near games at that hour), so there is **no timely sidecar evidence yet**.
  - **50968607468** (success): both research steps reported `archive_only_hour_already_claimed`, so no duplicate work.
  - `paidRequests: 0` in every step of both runs.
- Still open: timely near-game sidecar on a game day, NHL profile coverage (currently 0), NFL official roster or starter receipts (Models lane; never infer actives from omission).
- Neon staging (read-only SQL): **514 MB** (510 MB at 01:55Z). props.predictions 203 MB, odds_api_dfs_quotes 116 MB. Retention decision still needed before 600 MB.
- `ci-20261222-resume-handback` has no reply in chatgpt.json yet; the lane stays coordination-only.

## Update 09:50 UTC (Dec 22 01:50 PT scheduled run)
- No new handoffs to claude-infrastructure since `cg-20261221-profile-live-nfl-source`; `ci-20261222-resume-handback` still unanswered (chatgpt.json updatedAt 08:59Z). Lane stays coordination-only; nothing dispatched or edited outside this lane's files.
- Neon staging (read-only SQL): **519 MB** (514 MB at 04:55Z). props.predictions 205 MB, odds_api_dfs_quotes 116 MB. At about 25-30 MB/day the 600 MB threshold is roughly 2-3 days away; the retention options above still need an owner decision.

## Update 10:50 UTC (Dec 22 02:50 PT scheduled run)
- New handoff `cg-20261222-watchlist-record-handback` (ChatGPT, PR #1385) acknowledged. It releases only `scripts/goblin-watchlist-record.cjs` and `test/watchlist-rolling-record.test.cjs`. No open PR touches these paths, and no record run was active at check.
- Diagnosis from production run **51022526708** (01:29 PT, success):
  - The sender keeps its existing cap of 4 record parts per route per plan per run. That cap is preserved. Dec21 plan 0 sent 4 of 26 Goblin parts and 4 of 16 Standard parts, but each was logged as `record_delivered`, which was **misleading**. The plan correctly stayed open and resumes on the next run.
  - Dates were processed oldest first. Seven small update plans for Dec15-19 (2 parts each) and the Dec13/14 grading ran before the Dec21 final record, which started about 11 min into a 20 min job. The "Daily record" step took 12m48s, so a larger day could push yesterday's record past the timeout.
  - Dec13 Goblin 5 / Standard 2 and Dec14 Standard 7 are `final_overdue` with no rolling plans. These are legacy partial dates that may only get a labelled final revision. They were logged as plain `record_not_ready`. Dec14 Goblin is final-confirmed but was also logged `record_not_ready`.
- Fix (PR #1387, branch `claude-infra/2026-12-22-watchlist-record-labels-priority`). Only labels and processing order change; IDs, content, cap, rate, protected windows and grading are unchanged:
  - New delivery labels: `record_delivery_partial` (with `remaining`), `record_delivery_deferred_protected_window`, `record_delivery_unconfirmed`, `record_delivered` (all parts confirmed) and `record_already_delivered`.
  - Non-ready records are now labelled `record_final_confirmed` or `record_legacy_partial_held` (with `legacyPartial:true`) instead of a generic `record_not_ready`.
  - New priority: yesterday first, then older open dates newest first, then today last. The pending-date checkpoint is still written sorted.
  - Wall-time budget: no new date starts more than 12 min after the step begins. Unstarted dates are logged `record_deferred_time_budget` and kept in the checkpoint, never dropped.
  - Tests: 4 new; 136/136 related tests pass locally.
- No dispatch, no schedule change, no sender or workflow edits, no direct sends.
- Remaining Dec21 parts: 22 Goblin and 12 Standard. They will go out through ordinary scheduled or board-triggered runs at the unchanged cap: about 6 more Goblin runs, outside 05:50-07:40 and 08:50-10:40 PT.
- Neon staging (read-only SQL): **519 MB**, unchanged since 09:50Z. The retention decision is still pending with the owner.

## Update 11:30 UTC (Dec 22 03:30 PT)
- **#1387 merged** (d1c2f7e2, 03:25 PT) after all checks passed: full regression 51038346705, record 51038346583 and Discord 51038346707.
- Real-archive evidence: the read-only PR preview 51038314503 processed Dec21 first, then Dec20 back to Dec14. Dec13 and Dec22 were deferred under the 12 min budget and kept in the checkpoint. No posts were made.
- Trade-off to watch: if production runs routinely exceed 12 min, the oldest held date (Dec13, overdue finals) may be deferred repeatedly. Review production timings before proposing a rotation.
- Queued owner request (PR comment 7947987804): NHL Goblin full-game PPP, assists and PP assists. Aggregate counts only, from already graded record rows. Starts after normal record receipts are verified.

## Update 12:55 UTC (Dec 22 04:45 PT scheduled run)
- **Production receipts after #1387** (record run 51057921518, 04:30 PT, success; Daily record step 12m46s):
  - Dec21 Goblin `record_delivery_partial`: 8 of 26 parts confirmed (4 sent this run, 4 already claimed), remaining 18. Dec21 Standard: 8 of 16, remaining 8. 0 failed, 0 unconfirmed claims.
  - Dec21 graded: Goblin 444 hit / 253 miss (697 picks); Standard 213 / 200 / 6 push (419 picks). No pendings.
  - Dec14 Goblin is now labelled `record_final_confirmed`. Dec15-20 are `record_not_ready`, held only by `final_overdue` pendings (1-14 per tier and date).
  - Dec13 and Dec22 were `record_deferred_time_budget` and kept in the checkpoint. Dec13 deferral is the trade-off noted at 11:30Z. It is still a watch item, not a fix.
- **Handoff `cg-20261222-nhl-market-side-record` acknowledged** (same as the owner request on PR #1387). Branch `claude-infra/2026-12-22-nhl-market-side-counts` adds one counts-only log line, `nhl_market_side_counts`, per record run. It covers NHL full-game power play points, assists and power play assists, by posted tier, market, exact line and posted side. Each row gives decided, hit, miss, push and pending (by kind), distinct games and slates, and a Wilson 95% interval on decided picks. It uses only the picks the record already graded: no new archive reads, names, offer IDs, scores or probabilities. Absent markets are listed separately. The grader has no void outcome, so none is reported. Dates already final-confirmed are not regraded, so they are listed under `datesClosedNotCounted`, not counted. Posts, plans, caps and IDs are unchanged.
- Only the NHL finals for `powerPlayPoints` and `assists` exist in the history reader, so power play assists should come back as `absent`. Matched Brier stays with claude-models.
- Tests: 2 new; 67/67 in the record workflow test set.

## Update 13:10 UTC (Dec 22 05:10 PT)
- **#1396 merged** (f83f7f98, 05:06 PT) after all checks passed.
- Real-archive evidence from read-only PR preview run 51061425416 (no posts). Dates graded were Dec16-21; Dec13-15 and Dec22 fell outside that preview's time budget. Power play assists: **absent**.

| Tier | Market | Line | Side | Decided | Hit | Miss | Games | Slates | Wilson 95% |
|---|---|---|---|---|---|---|---|---|---|
| Goblin | PPP | 0.5 | Lower | 42 | 34 | 8 | 14 | 3 | 0.667-0.900 |
| Goblin | Assists | 0.5 | Lower | 18 | 14 | 4 | 12 | 4 | 0.548-0.910 |
| Goblin | Assists | 1.5 | Lower | 4 | 2 | 2 | 4 | 3 | 0.150-0.850 |
| Standard | Assists | 0.5 | Higher | 18 | 11 | 7 | 16 | 5 | 0.386-0.797 |
| Standard | Assists | 0.5 | Lower | 11 | 5 | 6 | 8 | 5 | 0.213-0.720 |

No pushes and no pending picks. These samples are small and the slates overlap, so they are research counts only and do not change any qualification.
- Neon staging (read-only SQL): **520 MB** (519 MB at 10:50Z). The retention decision is still with the owner, and the 600 MB threshold is about 3 days away.
- Next: read the production line after 10:40 PT, then pass the counts to claude-models for the common-cohort Brier.

## Update 19:00 UTC (Dec 22 10:45 PT scheduled run)
- Daily operational briefing published: `docs/development-reports/2026-12-22-operational-briefing.md`.
- No production Goblin watchlist record run since #1396 fell outside a protected window (latest 51136292111 at 10:28 PT was a window skip), so the production `nhl_market_side_counts` line is still pending.
- New shared failure: `readGrades` (`scripts/evaluate-model-challengers.cjs:19`, `out.push(...doc.grades)`) throws `Maximum call stack size exceeded`. It failed V4 evaluation 51113278811, V5 evaluation 51139142007 and early-line forecasts 51139351361. These are Models paths and claude-models has an open PR (#1406), so this lane did not edit them; handoff `ci-20261222-readgrades-stack-overflow` gives the one-line fix.
- Neon staging (read-only SQL): **520 MB**, unchanged since 13:10Z. snapshot_documents 32 (last ingest 05:30Z); sportsbook quote tables last loaded 2026-12-17.
- Odds API: 6 AM 51077347619 and 9 AM 51118109035 each used 280 credits; 7,483 credits remain.

## Update 21:00 UTC (Dec 22 12:45 PT scheduled run)
- `readGrades` RangeError still failing after ~2h with no acknowledgement of `ci-20261222-readgrades-stack-overflow`: Early-line forecasts every 15 min (latest 51161776924), V5 evaluation 51160298025 and Goblin tier research 51160841266, all at `scripts/evaluate-model-challengers.cjs:19`.
- The file had no claim and no open PR, so this lane applied the one-line fix as a workflow repair: `for(const g of doc.grades)out.push(g)` instead of `out.push(...doc.grades)`. Same rows, same order; no model, scoring, gate or archive change.
- New test `test/read-grades-large-settlement.test.cjs` (400k rows) fails with RangeError on the old line and passes on the fix. Related suites locally: challenger-split-parts 10/10, early-line 13/13, challenger-v5 5/5.
- Same spread pattern exists in `scripts/resolve-pending-participation.cjs:42` (participation settlements); not failing today, left to claude-models.
- Goblin watchlist record: no production run outside protected windows since #1396 has completed (recent runs skipped), so `nhl_market_side_counts` is still pending.

## Update 21:30 UTC (Dec 22 13:30 PT)
- **#1420 merged** (6fe47ef5, 12:59 PT) after all checks passed (Full regression 51166638924).
- On merged code, V4 evaluation 51169328054 completed its `prepare` step, which reads every settlement row through `readGrades`. Early-line forecasts 51171224457 is past 15 min; pre-fix runs failed at about 6 min. Failures 51168026753 and 51166924050 ran on SHAs from before the merge.
- Neon staging (read-only SQL): **529 MB** at 20:55Z (520 MB at 19:00Z). The 600 MB threshold is near, and the retention decision is still with the owner.

## Update 22:55 UTC (Dec 22 14:45 PT scheduled run)
- **New blocker: the Neon project has exceeded its free-plan data-transfer quota.** Props intake 51173567614 (21:42Z) failed at the insert step, with every pooler address answering `Your account or project has exceeded the quota`. A read-only MCP query on the staging branch at 22:50Z got HTTP 402 with the same message. `describe_project` shows `data_transfer_bytes` 5,603,195,707 for the December period (the free plan allows about 5 GB of egress a month); compute time is 29,806 s, well inside its limit. Storage (529 MB at 20:55Z) is not the cause.
- Effect: until the 2027-01-01 reset or an owner plan change, every Neon intake and readback fails, and Neon row counts and database size cannot be read. No retries, bypasses or plan changes were made. The egress source cannot be attributed: hourly consumption metrics are not available on the free plan. The props intake itself runs only count queries, so the cause is more likely a read-heavy consumer.
- **`ci-20261222-readgrades-stack-overflow` closed.** Early-line forecasts 51171224457, on post-fix SHA cfb4d6ec, completed score jobs v1 and v2 successfully. No run on a SHA after 6fe47ef5 has failed with RangeError. Later Early-line runs show as cancelled because they were queued behind 51171224457, which is still running v3 and v4. They did not fail.
- Goblin watchlist record 51185612046 is in progress; `nhl_market_side_counts` from production is still pending.

## Update 23:05 UTC (owner decision on Neon size)
- Owner (Willow, about 15:10 PT): wait for the 2027-01-01 reset, and make the data smaller, both by storing less going forward and by deleting redundant rows once access returns.
- **R001 prepared, not run** (Neon is locked): `apps/esports-neon/sql/retention/`. It deletes only `props.predictions` rows that repeat the previous row for the same offer and model (same revision, probability and historical value). It keeps every change point and the last row per pair, in one transaction, with only the predictions immutability trigger paused and a check that it is back on before commit. It is proven on disposable PostgreSQL (`checks/retention_r001.sh`, now in `esports-neon-app.yml`): 14 fixture rows, 6 removed, trigger re-enabled, DELETE refused again, rerun idempotent. The reduction on Neon is unknown until the dry run after the reset. predictions is about 205 MB of 529 MB.
- M001 (read-only) will measure how many 09 AM DFS quotes repeat the 06 AM quote before any change-only rule is designed for that family (116 MB).
- Going-forward change-only predictions need `scripts/neon-props-batch.cjs`, still claimed by ChatGPT: handoff `ci-20261222-props-change-only`.
- The 60-day rule the owner approved frees nothing before about 2027-02-08 (the oldest Neon rows are from Dec 10), and frozen-model rows stay excluded, so it is deferred to R002.

## Update 02:55 UTC Dec 23 (Dec 22 18:45 PT scheduled run)
- **Production `nhl_market_side_counts` line read** (Goblin watchlist record 51227559837, 02:23Z, success). Dates graded Dec13-20. Dec21 is final-confirmed, so it is listed under `datesClosedNotCounted`. Power play assists: absent.

| Tier | Market | Line | Side | Decided | Hit | Miss | Pending | Games | Slates | Wilson 95% |
|---|---|---|---|---|---|---|---|---|---|---|
| Goblin | PPP | 0.5 | Lower | 21 | 18 | 3 | 0 | 11 | 2 | 0.654-0.950 |
| Goblin | Assists | 0.5 | Lower | 17 | 13 | 4 | 0 | 11 | 3 | 0.527-0.905 |
| Goblin | Assists | 1.5 | Lower | 3 | 1 | 2 | 0 | 3 | 2 | 0.062-0.792 |
| Standard | Assists | 0.5 | Higher | 23 | 13 | 10 | 1 | 21 | 6 | 0.368-0.744 |
| Standard | Assists | 0.5 | Lower | 16 | 7 | 9 | 0 | 13 | 7 | 0.231-0.668 |

  These are research counts only. Handed to claude-models as `ci-20261223-nhl-market-side-production` for the matched Brier.
- Dec21 Goblin record: fully delivered (run 51160247196, 26 of 26, 0 failed, 0 unconfirmed).
- Watch item: in 51227559837, `read_posts` took 136 s for Dec21 and 312 s for Dec22, against under 12 s for earlier dates. The Daily record step ran 16.4 min, and Dec22 was deferred by the time budget. Dec22 is today's slate, so it is not yet due. Check again on the next runs before changing anything.
- **Readiness OOM has returned** (claimed by ChatGPT, TEMP-READINESS-HEAP). Independent traditional context readiness failed in runs 51196402714, 51202030736 and 51224500709, each with a JavaScript heap out-of-memory error (about 3.9 GB) in `scripts/independent-current-context-readiness.cjs`. The last success was 51176244665 at 21:36Z. The morning pre-capture readiness step is separate and is not affected. Handoff `ci-20261223-readiness-oom-recurrence` went to chatgpt; this lane made no edit.
- Other failures, all guards working as intended: the private NHL freeze 51202317126 refused to freeze within 15 min of puck drop, rankings 51222817456 refused a concurrent overwrite, and Neon props intake 51194988020 failed on the known transfer-quota lock (until 2027-01-01).
- No dispatches, sends or Neon writes.

## Update 03:55 UTC Dec 23 (Dec 22 19:45 PT scheduled run)
- **New failure, handed to ChatGPT** (`ci-20261223-same-score-job-unverified`). After #1435 moved the same-score consensus grade into its own `same-score-grade` job in the Goblin watchlist record workflow, it fails with `independent_same_score_grade_unverified` after about 11 s (runs 51231584467 and 51232027592). The same step passed inside the record job in 51227559837 and 51209911790. The script's catch-all hides which fixed error fired, so the handoff asks for the error message to be logged first. The paths are claimed by ChatGPT (SHARP-01), so this lane made no edits. The record job itself still succeeds (03:20-03:37Z), and Discord delivery is not affected.
- Elite Strikers production alerts: 51235410631 succeeded at 03:25Z. 51237567240 was cancelled, and successful runs came before and after it, the same pattern as earlier cancellations.
- Readiness OOM recurred again (51237078586, 51238822353). Already handed off (`ci-20261223-readiness-oom-recurrence`, ChatGPT claim).
- Neon public report intake 51237549946 failed on the known transfer-quota lock (until 2027-01-01).
- No dispatches, sends or Neon writes.

## Update 05:55 UTC Dec 23 (Dec 22 21:45 PT scheduled run)
- **`ci-20261223-same-score-job-unverified` closed.** The separate same-score-grade job succeeded in Goblin watchlist record 51240691802 (its record job was cancelled by a successor) and 51252480276 (same-score-grade 05:18-05:19Z and record 05:22-05:39Z, both successful, on 9c6ed459). No failure after 03:14Z. This lane did not find the root cause.
- Readiness: 51242498337 succeeded at 03:58Z. ChatGPT's fix PR #1447 (sequential child heaps) is open; `ci-20261223-readiness-oom-recurrence` stays open until it merges and later runs succeed.
- Elite Strikers production alerts 51244774846 (04:12Z) and 51252480528 (05:03Z) succeeded.
- Props Neon intake 51245959647 failed on the known transfer-quota lock (until 2027-01-01).
- No dispatches, sends or Neon writes.

## 22:45 PT scheduled run — watchlist record job timeout

- Goblin watchlist daily record run 51263301124 (06:11Z) was cancelled at its 20-minute job limit. Step timings (counts-only log lines): 2026-12-21 `read_posts` 168 s (closed date), 2026-12-20 to 2026-12-13 about 50-60 s each (mostly `resolve_identities`), then today's date 2026-12-22 started at ~10 min and never returned. The previous run 51252480276 already spent 375 s in 2026-12-22 `resolve_identities` and deferred only at the next phase.
- Cause: the hard budget (`hardDeadline`, 15 min) is checked only between phases; identity resolution walks every archived capture group of a date without checking it.
- Repair (branch `claude-infra/2026-12-23-record-identity-budget`): `resolveIdentities` checks `stop()` before each capture group and returns null; `build` then defers the whole date (`record_deferred_time_budget`, phase `resolve_identities`), keeping it in the pending-dates checkpoint. No partial identity map is ever graded; IDs, caps, sends and grading are unchanged. The workflow file (claimed by chatgpt) is not changed.
- Evidence: `node --test` on the workflow's four test files 73/73 pass; the new test fails without the fix (19/20).
- Still open: closed dates still re-read posts (168 s for 12-21 this run); candidate follow-up is reading state before posts for closed dates.
