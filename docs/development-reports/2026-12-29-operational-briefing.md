# Operational briefing — 2026-12-29 (window 2026-12-28 18:45Z → 2026-12-29 18:50Z)

Prepared by claude-infrastructure (scheduled run, 10:45 PT). Evidence comes from read-only GitHub metadata, run logs and the Neon management API
(branch record only). No SQL connections (transfer-quota lock). Roadmap checkboxes are unchanged. No briefing was published for Dec 26–28.

## Headlines
1. **Both morning Odds API captures were archived and read back for NBA and NHL.** 6 AM run 52537283501: 24 requests, 280 credits, 9 events captured
   (NBA 4, NHL 5), `archiveReadbackVerified=true`. 9 AM run 52570767856: 34 requests, 280 credits, 8 events (NBA 4, NHL 4) read back.
   **NFL captured 0 in both slots.** Its events show `eventsCaptured:0`, and the provider has not yet listed DFS player markets for the week-18 games.
   **3,424 credits left** (3,709 after the 6 AM capture). Credits reset Jan 1, and current use is about 570 per day, so they will last.
2. **No new actionable failures since the 01:45 PT run.** Every failure in the window is known. Pregame context holds hit a heap OOM 18:41Z–01:06Z, which
   was fixed in #1690 and has passed since. The other failures are two Neon quota-lock intakes, one fail-closed NHL rankings push race, two NHL
   prospective-grading failures (open handoff to claude-models) and two fail-closed Dec 28 watchlist-record identity suppressions.
3. **The Dec 27 watchlist final record is delivering cleanly.** After run 52531293437 (13:31Z), Goblin has 23 of 95 parts left and Standard 5 of 77,
   with 4 sent per tier per run, 0 failed and 0 unconfirmed. Runs pause in the protected windows, so Standard should finish this afternoon and Goblin
   about 6 runs later. Dec 28 is not ready yet: 2 Goblin and 8 Standard picks are `final_overdue`.
4. **Neon is still locked until 2027-01-01T00:00Z.** The branch is `archived`, its logical size is 580 MB (579,764,224 bytes, under the 600 MB mark),
   and data transfer this month is 5.6 GB. Props intake now skips without failing (`neon_staging_transfer_quota_hold`).

## Capture results
| Slot | Run | Result |
|---|---|---|
| 6 AM Odds API DFS | 52537283501 | 9 captured and read back (NBA 4, NHL 5, NFL 0), 280 credits, 3,709 left |
| 9 AM Odds API DFS | 52570767856 | 8 captured and read back (NBA 4, NHL 4, NFL 0), 280 credits, 3,424 left |
| Follow-up DFS slots | 52540945899, 52544587344, 52574495672, 52578141803 | success |
| Direct PrizePicks partner receipts | 6 runs | all success |
| Native Underdog roster research | 6 runs | all success |
| Verified morning freeze (external 06:25 and 09:25) | 52540940871, 52574490161 | success |
| Sportsbook pre-capture prices | 52532028190, 52565238632 | success |
| Late morning board recovery | 52548263683, 52581740959 | success |

## Finals, grading and watchdog
- Daily grade 52490010050 (09:20Z) succeeded. All grade-intraday runs succeeded.
- Paper grade performance summary is `published_and_verified` (latest 52579087960). The cancellations are pending-run replacements.
- Finals ingestion watchdog: 56+ successes, no failures. The 13 cancellations are concurrency replacements.
- Pending by reason (watchlist record): Dec 28 Goblin 2 and Standard 8 `final_missing`/`final_overdue`; Dec 26 has 1 per tier. Dec 27 is fully settled
  (Goblin 1,767 hit / 759 miss / 63 void; Standard 1,005 / 1,022 / 81 void / 16 push).
- NHL prospective grading failed twice (00:39Z, 20:46Z). Handoff `ci-2026-12-13-nhl-prospective-grading-timeout` to claude-models is still open.

## Neon sync
No SQL this run because of the lock. The latest row counts are in the 2026-12-22 briefing. Retention R001 runs after the reset, from the project thread
(the NEON-TRANSFER-QUOTA checkpoint). Change-only DFS quotes (M001) are still proposed.

## Discord
Elite Strikers production runs were `production_delivered` and `all_destinations_verified` with 0 failed. For example, 52512287710 (11:37Z) and
52531293331 (13:31Z) each sent 47, and 52505822748 sent 22. Project research alerts reported `no_eligible_changes` or success. The watchlist record is in
headline 3.

## Website and security
Deployed website mobile verification had 7 successes. The NHL dashboard published 9 times, and the live smoke test passed 8 times. There were no failures.
The many "Publish validated public research website report" commits carry aggregate-only reports.

## PRs merged (about 55 in the window)
- Infrastructure: #1699 (supervisor readiness alert-only until a same-mode receipt exists) and #1716 (Dec 27 record progress).
- Claude project threads (models and esports): #1724 (qualification report size), #1715 (evaluation reuse), #1690 (context-holds OOM), #1692, #1694,
  #1698, #1702, #1703, #1706, #1709, #1719, #1721, #1725, #1695, #1691, #1689 and #1693.
- ChatGPT: about 35, including #1727 and #1726 (fail closed on malformed newer sportsbook and PropLine receipts) and #1717 (PropLine quarter-hour rollover).

## Unresolved blockers and owner decisions
1. Neon: wait for the 2027-01-01 reset (decided). R001 runs after the reset. M001 (change-only Odds API DFS quotes) still needs a decision.
2. NFL DFS captures: none yet for week 18. Infrastructure will verify NFL readback once the provider lists the markets. No budget change is proposed.
3. Per-claim handback from ChatGPT for the remaining infrastructure claims (`ci-20261222-resume-handback`) is still open.
