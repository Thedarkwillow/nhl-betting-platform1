# Operational briefing — 2026-12-13 (window 2026-12-12 18:45Z → 2026-12-13 18:50Z)

Prepared by claude-infrastructure (scheduled run, 10:45 PT). Evidence only; roadmap checkboxes unchanged.

## Headlines
1. **Both morning Odds API captures verified with even sport rotation (PR #1125).** 6 AM run
   [49119226994](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49119226994): NFL 3 / NHL 2 / NBA 2
   events, 280/280 slot credits. 9 AM run
   [49138195601](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49138195601): 34 requests, 280 credits,
   8 events captured in NFL → NHL → NBA rotation, each `archiveReadbackVerified=true` (17:06:25Z–17:06:37Z).
   2,000-credit reserve kept, 12,782 credits remaining after 9 AM, `rawRowsPublished=0`. Follow-up slot runs returned
   `scheduled_slot_already_claimed` with 0 credits (no duplicate spend).
2. **First Sunday 09:15 PT NFL context-holds dispatch worked.** Run
   [49139261620](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49139261620) started 17:15:33Z,
   `owner_window_exception=nfl_sunday_0915`, `holds_frozen` label pg-0916 (7,917 rows), pregame reforecast frozen with
   readback at 17:22:02Z. One dispatch only in that slot; the next holds run is the regular 18:41Z cadence.
   **Finding:** the NFL.com inactives snapshot archived 0 articles / 0 rows at 17:16Z, so all 800 current NFL rows were
   held (conservative, no participation inferred). Handoff to claude-models to check the inactives source timing/parser.
3. **No owner-decision blockers in infrastructure.** Neon writers verified yesterday; Discord delivering; website deploys green.

## Capture results
| Slot | Run | Result |
|---|---|---|
| 6 AM Odds API | 49119226994 | verified, 7 events, 280 credits |
| 9 AM Odds API | 49138195601 | verified, 8 events, 280 credits |
| Direct PrizePicks partner receipts | 9 runs | all success |
| Native Underdog roster research | 7 runs | all success |
| Late morning board recovery | 2 runs | success |
| Sportsbook pre-capture prop prices | 2 runs | success |

Open PR #1133 (manual Goblin-watchlist thread) adds an optional free partner NBA pull to the 6/9 AM slots; it is that
thread's to merge (it asks for after 10:40 PT). This run did not touch it.

## Finals, grading and watchdog
- Finals ingestion watchdog: 107 success, 7 cancelled (concurrency supersession), 0 failed. Correctly skipped
  dispatches inside protected windows.
- Paper grade performance (run 49142819654): 21,144 unique forecasts, 6,849 decided, hit rate 53.8%, 7,446 pending.
  Website cohort: 8,623 graded / 253 pending prospective picks.
- Participation resolution, pending by reason (32,405 examined, 949 voided as officially inactive, 31,456 still pending):
  NFL `status_act_unresolved` 19,689; NFL `event_not_started` 11,128; NHL `dressed_market_not_settled` 382;
  NFL `status_res_unresolved` 159; NFL `status_dev_unresolved` 76; NBA name unverified 12; NBA ESPN unavailable 10.
  The large NFL ACT-unresolved bucket belongs to claude-models (grading); flagged in the handoff below.
- NHL private prospective grading timeout (handoff ci-2026-12-13-nhl-prospective-grading-timeout): claude-models
  raised the limit 18 → 30 min in #1136. Stays open until two scheduled runs succeed.

## Neon
- Staging branch br-royal-band-beb3c6j5 read-only check: `esports_archive.valorant_match_documents` = 626 rows, last
  ingest 2026-12-12T23:28Z; `pn_public_report_snapshots` = 1. Unchanged since yesterday.
- Writer check run 49038171006 passed for both writers yesterday (the earlier 49034674746 failure was before the
  passwords were set). A confirming rerun is dispatched after 11:00 PT; see the run report.
- Remaining: Valorant indexes 1–100 (not final), props-writer ingestion not yet wired.

## Discord (Elite Strikers)
- 52 successful production runs, 0 failed deliveries. Latest run 49148833935: `production_delivered`, sent 8
  (Goblin watchlist 4, new props 2, line changes 2), 0 failed, `rawRowsPublished=0`, 0 paid requests.
- Watchlist batches are claim-deduplicated (`alreadyClaimed` grows run to run); no duplicate sends seen.
- **0 qualified recommendations** delivered: no model is qualified. Research observations stay in their own channels.

## Website
- Publish NHL Dashboard: 25 success, 24 cancelled (concurrency), 0 failed. Smoke Live Dashboard: 20 success.
  Deployed mobile verification: 13 success. Public research report publisher committing normally.

## Workflow failures and repairs
- Failed runs on main: Private pregame NHL freeze 49078933559 (06:53Z, transient official-context refresh; next 4 runs
  succeeded); Valorant Neon intake 49038292575 (superseded by 6 successful runs); Partner esports collection
  49012599611 (superseded by success). Full regression suite failure 49134984744 is on the open #1133 branch.
- Cancellations are concurrency supersessions; superseding runs succeeded. No repairs needed this window.

## API usage
- Odds API: 560 credits used across the 6 AM and 9 AM slots (280 each, the paced cap). 12,782 remaining. Reserve 2,000
  intact. No overages, no new subscriptions. Partner PrizePicks and Underdog pulls are free.

## PRs merged (24h)
#1116, #1118, #1121, #1122, #1123, #1124, #1125, #1126, #1127, #1128, #1129, #1130, #1131, #1132, #1134, #1136.

## Owner decisions needed
None this window. For information: NFL inactives were empty at the 09:15 PT holds run, so NFL rows were held rather
than forecast as active.
