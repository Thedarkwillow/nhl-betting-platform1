# Operational briefing — 2027-01-01 (window 2026-12-31 18:45Z → 2027-01-01 18:55Z)

Prepared by claude-infrastructure (scheduled run, 10:45 PT). Evidence comes from read-only GitHub metadata and run logs, plus read-only SQL on
Neon staging branch `br-royal-band-beb3c6j5`. Roadmap checkboxes are unchanged. The runs API returns at most 400 rows per query here, so
per-workflow counts cover 14:09Z onward. Failures were queried across the full window by status.

## Headlines
1. **Neon staging is 835 MB, about 189 MB under the 1 GiB free-plan branch limit.** Read-only SQL at 18:50Z: 835,452,928 bytes. The Dec 31
   backlog of 25 snapshot documents added about 270 MB overnight, so the database passed the 600 MB retention threshold. New pregame snapshot
   documents arrive about twice a day at roughly 11 MB each, so there are roughly 8 days of headroom at the current rate. Willow needs to decide on
   retention R001 (dry run: 133,381 redundant predictions) or another retention option before then.
2. **Props intake is restored after the reset.** Three out-of-memory failures (00:11Z, 01:15Z, 02:25Z) and one timeout were repaired by #1841
   and #1843. Run 53085236426 (04:20Z) wrote the 25-document backlog with an empty quarantine. Every later intake that executed wrote
   `props_written_staging` with quarantine `{}`. For example, 53164234079 verified 533,375 prior grade receipts.
3. **Both morning Odds API captures captured NBA and NHL events and read them back. NFL was 0 of 15 in both slots.** The monthly credits reset
   (19,716 left after the 6 AM slot). The NFL events start Jan 3, and the paced per-slot budget (#1125) deferred them
   (`complete_event_exceeds_budget` at 6 AM, `quota_or_provider_stop` at 9 AM). This matches the game-day rotation: yesterday's NFL readback came on
   the Dec 31 game day. The Jan 3 NFL capture should be confirmed on Sunday.
4. **Today's morning pregame snapshot is not in Neon yet, and this is expected.** Snapshot run 53160846795 finished at 16:58Z (08:58 PT), inside the
   protected window. The 17:28–18:10Z intakes skipped on `protected_capture_window` as designed. The 18:45Z intake was skipped because its
   triggering paper-grade run was cancelled. The next successful paper-grade run ingests it. Neon still holds 57 snapshot documents, the latest from Dec 31 18:51Z.

## Capture results
| Slot | Run | Result |
|---|---|---|
| 6 AM Odds API DFS | 53149224686 | 9 captured and read back (NBA 4 of 6, NHL 5 of 5, NFL 0 of 15), 39 requests, 279 credits, 19,716 left |
| 9 AM Odds API DFS | 53170492063 | 8 captured and read back (NBA 4 of 6, NHL 4 of 19, NFL 0 of 15), 37 requests, 280 credits, 19,431 left |
| Follow-up DFS slots | 53151545425, 53153823849, 53172976647, 53175403518 | success (`scheduled_slot_already_claimed`, 0 credits) |
| Sportsbook pre-capture prices | 53145904652, 53166892586 | success |
| Late morning board recovery | 53156109243, 53177790891 | success |
| Direct PrizePicks partner morning receipts | 5 runs | success |

## Finals, grading and watchdog
- Finals ingestion watchdog: 42 successes since 14:09Z and no failures in the window. The 12 cancellations are concurrency replacements.
- The Jan 1 grades (53118557576, 53125892985) matched 709 BAL at CIN rows to 2026 results (#1826, from the claude-models report). 64 receiving rows
  are still waiting for nflverse snap data (#1729).
- Pending backlog at 10:54Z: 23,268 rows. 23,204 are for games that have not started.
- Watchlist record: the last run that executed, 53145362967 (13:30Z), reported `record_delivery_partial` with 4 sent and 0 failed. Record runs inside
  the protected windows skipped as designed.

## Neon sync (read-only SQL, 18:50Z)
| Schema | Live rows |
|---|---|
| props | 2,988,162 (offers 339,834, grades 301,455, snapshot documents 57) |
| sports_stats | 294,528 |
| sportsbook_quotes | 186,660 |
| esports_stats | 19,763 |
| esports_archive | 630 |
| esports (normalized) | 0 |

Database size: 835,452,928 bytes (it was 557,031,424 at 02:46Z, before the backlog was written).

## Discord
Elite Strikers production: 19 of 20 dispatched runs in the window succeeded, and 1 was cancelled. Sampled runs 53162268616 (20 sent),
53164091071 (1) and 53167743141 (5) were `production_delivered` with `all_destinations_verified` and 0 failed. The retry-cutoff guard #1830 is live.

## Website and security
Deployed website mobile verification had 7 successes and the NHL dashboard published 6 times (since 14:09Z). There were no failures.

## Workflow failures and repairs
| Workflow | Runs | Status |
|---|---|---|
| Restricted props Neon staging intake | 53060275156, 53067784570, 53075581143 (OOM), 53080631354 | repaired by #1841 and #1843. Restored from 53085236426 on |
| Goblin and alternate-line challenger research | 53096194536 | upload `ECONNRESET` lost the report. Repaired by #1847 (claude-models) |
| Public NFL native history | 53035148609, 53087701096 | transient. 4 later runs succeeded, the latest 53108090667 |
| Neon public report intake | 53029569043 | quota lock before the reset. The dispatched run 53071347840 succeeded |

There were no timed-out, startup-failure or action-required runs. The cancellations (Finals watchdog, Paper grade summary, Multisport board
research and Early-line forecasts) were replaced by newer runs.

## API usage
Odds API: 559 credits were used in the two morning slots after the monthly reset, with 19,431 left.

## PRs merged (29 in the window)
- Infrastructure (10): the props batch memory fix #1841, progress lines and the 45-minute timeout #1843, the Discord retry guard #1830, and reports.
- Claude project threads (9): #1847 (report upload retry), #1842 and #1826 (NFL season year after New Year), #1840 (Neon OOM handoff and R001 dry
  run), #1836, #1829 and #1818.
- ChatGPT (10): #1833, #1832, #1831, #1828, #1827, #1825, #1824, #1823, #1821 and #1820.

## Unresolved blockers and owner decisions
1. **Neon retention (owner decision, urgent):** 835 MB of 1 GiB, with about 8 days of headroom. Options: R001, or the change-only DFS quotes
   proposal M001, or both.
2. The handoffs `ci-20270101-props-batch-builder-oom` and `ci-20270101-neon-props-batch-oom` have their acceptance evidence. The project thread's
   NEON-TRANSFER-QUOTA claim still holds the lane file and should close them.
3. NFL playoffs: `cm-20270101-nfl-playoff-games` is waiting for chatgpt, and PR #1848 (playoff archive) is open.
4. There are no new handoffs to claude-infrastructure in this window.
