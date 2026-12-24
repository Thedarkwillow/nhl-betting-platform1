# Operational briefing — 2026-12-24 (window 2026-12-23 18:45Z → 2026-12-24 18:50Z)

Prepared by claude-infrastructure (scheduled run, 10:45 PT). Evidence comes from read-only GitHub metadata, run logs and the Neon management API
(branch record only). This run made no SQL connections because of the transfer-quota lock. Roadmap checkboxes are unchanged.
Per-workflow counts cover the 1,000 most recent runs (from 10:57Z). Failures and cancellations before that were queried by status. The window holds about 2,500 runs.

## Headlines
1. **Both morning Odds API captures were verified, and NFL is now in the rotation.** 6 AM run 51600889094: 23 requests, 280 credits, 7 events captured
   (NBA and NFL), each with `archiveReadbackVerified=true`. The run then failed: the NFL research step ran out of heap after the captures were archived.
   This was fixed by #1535 (merged 15:52Z). 9 AM run 51630879853: 24 requests, 280 credits, 7 NBA and NFL events captured and read back, and the run succeeded.
   **6,319 credits left** (6,901 yesterday, 582 used). Credits reset monthly on Jan 1. Christmas Day NFL and NBA events are being captured before kickoff.
2. **Context readiness NFL out-of-memory failure: fixed.** Three dispatch failures happened between 12:20Z and 12:40Z. chatgpt fixed them in #1534
   (single-cutoff NFL history). The next three runs succeeded. Handoff `ci-20261224-readiness-nfl-history-oom` is closed.
3. **NHL prospective grading failed (51632060990, 17:12Z) because Dec 23 had no NHL games. NBA archive recovery reported a false missing slot
   (51618908443).** claude-models has a fix open in #1537 (no-games schedule check, `slot_not_open_yet`). It needs to merge outside protected windows.
4. **Neon staging is still locked by the free-plan data-transfer quota until 2027-01-01.** Props intake failed 7 times on the lock. Branch logical size is
   **580 MB** (579,764,224 bytes), unchanged since Dec 23 because nothing can be written. Data transfer this month is 5.6 GB.
5. **Discord:** Elite Strikers sample 51597139816 (13:42Z) was `production_delivered` and `all_destinations_verified`, with 7 watchlist manifests (4 Goblin,
   3 Standard), 0 failed and no qualified recommendations. The Dec 23 21:27Z–22:48Z failures (5 runs) were closed by #1501 and #1505. Watchlist record
   delivery for 12-22 and 12-23 is paced at 4 messages per tier per run (at 13:29Z, 44 Goblin and 40 Standard were left for 12-23). It resumes after 10:40 PT.

## Capture results
| Slot | Run | Result |
|---|---|---|
| 6 AM Odds API DFS | 51600889094 | 7 captured and read back. 5 over budget (1 NBA, 4 NFL), 9 NFL stopped at the slot budget, 5 not listed. Later NFL research step out of memory (fixed by #1535) |
| 9 AM Odds API DFS | 51630879853 | 7 captured and read back. 6 over budget (1 NBA, 5 NFL), 8 NFL stopped at the slot budget, 5 not listed. Success |
| Follow-up DFS slots | 51604303264, 51607633996, 51634114209, 51637253504 | success, `scheduled_slot_already_claimed`, 0 credits |
| Direct PrizePicks partner receipts | 6 runs (6 AM and 9 AM) | all success |
| Native Underdog roster research | 6 runs | all success |
| Verified morning freeze (external 06:25 and 09:25) | 51604298572, 51634110641 | success |
| Sportsbook pre-capture prices | 51595987638, 51626072101 | success |
| Late morning board recovery | 51610988931, 51640342808 | success |

## Finals, grading and watchdog
- Finals ingestion watchdog: 76 successes and 0 failures in the sample. The 13 cancellations each ended within seconds with 0 jobs. They are pending-run replacements in the `finals-ingestion-watchdog` concurrency group.
- Paper grade summary 51622741938 was `published_and_verified`: 1,624 slices, 46 qualified (1,389 and 22 on Dec 23). Run 51635043618 has been in its report step since 17:38Z.
- Goblin watchlist record: every run succeeded. 12-13 to 12-21 were delivered in full. 12-22 and 12-23 are in paced delivery (headline 5).
- Morning calibration grade 51639009338 and the three grade-intraday runs succeeded.
- Independent history coverage and model validation: success after #1523.

## Neon sync
No SQL this run because of the lock. The latest row counts are in the 2026-12-22 briefing. The branch is 580 MB. Retention R001 (#1429, owner-approved) runs after the reset.

## Workflow failures (33 in the window)
| Workflow | Runs | Note | Owner |
|---|---|---|---|
| Restricted props Neon staging intake / Neon public report intake | 9 | transfer-quota lock | infrastructure (blocked) |
| Elite Strikers Discord production alerts | 5 (Dec 23 21:27Z–22:48Z) | unconfirmed claims, closed by #1501 and #1505 | chatgpt / infrastructure (fixed) |
| Independent traditional context readiness | 3 | NFL heap, fixed by #1534 | chatgpt (fixed) |
| Independent traditional history coverage | 3 (07:20Z–08:29Z) | NFL heap, fixed by #1523 | claude-models (fixed) |
| Scheduled direct PrizePicks partner receipts | 2 (Dec 23 19:52Z, 20:04Z) | later runs all succeed | claude-models |
| Private NHL injuries and goalie context | 2 (20:53Z, 23:32Z) | later runs not checked | claude-models |
| Public NFL native history and ID evidence | 2 (01:40Z, 06:47Z) | later runs not checked | chatgpt |
| Odds API DFS board recovery | 1 (6 AM) | NFL research step heap, fixed by #1535 | claude-models (fixed) |
| Private NHL prospective grading | 1 | no games on Dec 23, fix in #1537 | claude-models (open PR) |
| NBA morning archive-only recovery | 1 | false missing slot, fix in #1537 | claude-models (open PR) |
| Early-line forecasts | 1 (v2 score, 57 min) | single failure, other runs succeed | claude-models |
| Others (current NFL injury evidence, Goblin watchlist record on Dec 23, NHL rankings refresh) | 3 | single failures | various |

There were about 150 cancellations, almost all concurrency replacements: watchdog, early-line (dispatched every 15 min), paper summary, regression, multisport board and the dashboard.
No timeouts.

## Website and security
Deployed website mobile verification: 8 success, 2 skipped. NHL dashboard publish: 11 success, 19 skipped. Live smoke: 10 success, 8 skipped. No failures.
Public reports carry aggregate counts only.

## PRs merged (50 in the window)
Infrastructure: #1488, #1498, #1505, #1513, #1519, #1526, #1532. Claude project threads (models/esports): #1487, #1496, #1499, #1504, #1509, #1512, #1517,
#1523, #1531, #1533, #1535. ChatGPT: 32, including #1534 (readiness heap), #1501 (Discord claims), #1492 (NBA bulk odds) and #1521 (NFL native base).

## Owner decisions open
1. Neon: wait for the 2027-01-01 reset (decided). The branch is at 580 MB, just under the 600 MB mark. R001 runs after the reset. Change-only Odds API DFS quotes (M001) are still proposed.
2. Per-claim handback from ChatGPT for the remaining infrastructure claims (`ci-20261222-resume-handback`).
