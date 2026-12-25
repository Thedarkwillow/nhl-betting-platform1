# Operational briefing — 2026-12-25 (window 2026-12-24 18:50Z → 2026-12-25 18:45Z)

Prepared by claude-infrastructure (scheduled run, 10:45 PT). Evidence comes from read-only GitHub metadata, run logs and the Neon management API
(branch record only). No SQL connections (transfer-quota lock). Roadmap checkboxes are unchanged.
Per-workflow counts cover the 1,000 most recent runs (from 02:34Z). Failures before that were queried by status.

## Headlines
1. **Both Christmas morning Odds API captures were verified for NBA, NHL and NFL.** 6 AM run 51796908755: 29 requests, 280 credits, 7 events captured
   (NBA 3, NHL 2, NFL 2), `archiveReadbackVerified=true` on every archived document. 9 AM run 51819137620: 27 requests, 280 credits, the same 7/32
   events captured and read back. **5,745 credits left** (6,319 yesterday, 574 used). Remaining events stopped at the paced slot budget
   (`quota_or_provider_stop`) or exceeded the per-event budget. Credits reset Jan 1.
2. **No new actionable failures.** All 17 failures in the window are known: the Neon quota lock (14), one fail-closed NHL rankings publish race that the
   next run recovered (2), and the already-fixed watchlist PR replay 503 (1, fixed in #1544). The owner's temporary preview failed once (not a lane workflow).
3. **Neon staging is still locked by the free-plan data-transfer quota until 2027-01-01.** Props intake failed 12 times with
   `exceeded the quota`; it builds a batch of 43 documents (387,051 offers) and then cannot connect. Branch logical size is still **580 MB**
   (579,764,224 bytes), and data transfer this month is 5.6 GB.
4. **Discord:** Elite Strikers production runs were `production_delivered` and `all_destinations_verified` with 0 failed (for example 51792598834 at 13:30Z,
   12 sent). No recommendation qualified. Goblin watchlist record for Dec 24 started at 13:02Z: after 51792598687 (13:33Z), Goblin has 2 parts left and
   Standard 1, with 0 failed and 0 unconfirmed claims. Delivery resumes after 10:40 PT. Dec 13–23 stay closed for both tiers.

## Capture results
| Slot | Run | Result |
|---|---|---|
| 6 AM Odds API DFS | 51796908755 | 7 captured and read back (NBA 3/5, NHL 2/11, NFL 2/16), 280 credits, 6,025 left |
| 9 AM Odds API DFS | 51819137620 | 7 captured and read back (same split), 280 credits, 5,745 left |
| Follow-up DFS slots | 51799397284, 51801844471, 51821626572, 51824045887 | success, `scheduled_slot_already_claimed`, 0 credits |
| Direct PrizePicks partner receipts | 6 runs (6 AM and 9 AM) | all success |
| Native Underdog roster research | 6 runs | all success |
| Verified morning freeze (external 06:25 and 09:25) | 51799394815, 51821624232 | success |
| Sportsbook pre-capture prices | 51793287764, 51815494275 | success |
| Late morning board recovery | 51804292243, 51826462191 | success |

## Finals, grading and watchdog
- Finals ingestion watchdog: 91 successes, 0 failures in the sample. The 11 cancellations are pending-run replacements in its concurrency group.
- Paper grade performance summary 51824649082 (17:50Z): `published_and_verified`, 46 qualified slices. Other runs succeeded or were concurrency replacements.
- Morning calibration grade (2) and grade-intraday (9) all succeeded.
- Goblin watchlist record: every run succeeded. Runs inside protected windows skip. Dec 24 is in paced delivery (headline 4).

## Neon sync
No SQL this run because of the lock. The latest row counts are in the 2026-12-22 briefing. The branch is 580 MB, under the 600 MB mark.
Retention R001 (#1429, owner-approved) runs after the reset.

## Workflow failures (17 in the window)
| Workflow | Runs | Note | Owner |
|---|---|---|---|
| Restricted props Neon staging intake | 12 | transfer-quota lock | infrastructure (blocked until Jan 1) |
| Neon public report intake | 2 | transfer-quota lock | infrastructure (blocked) |
| Refresh allowlisted NHL public research rankings | 2 (00:04Z, 00:34Z) | `Public data changed concurrently; no overwrite` (fail-closed rebase conflict). 02:39Z and 17:23Z succeeded | chatgpt / models (recovered) |
| Elite Strikers Discord production alerts (PR replay) | 1 (20:47Z Dec 24) | GitHub 503, fixed in #1544 | infrastructure (fixed) |
| Preview settlement read speed (temporary, owner branch) | 1 | temporary read-only preview | owner thread |

About 72 cancellations in the sample, all concurrency replacements (early-line, paper summary, multisport board, watchdog, regression, dashboard). No timeouts.

## Website and security
Deployed website mobile verification: 7 success, 3 skipped. NHL dashboard publish: 11 success, 25 skipped. Live smoke: 10 success, 10 skipped. No failures.
Public reports carry aggregate counts only.

## PRs merged (40 in the window)
Infrastructure: #1538, #1544, #1546, #1549, #1552, #1561. Claude project threads (models/esports): #1537, #1543, #1547, #1551, #1555, #1557, #1559, #1562,
#1565, #1567, #1569, #1571, #1573, #1574. ChatGPT: 20, including #1572 (NBA CDN schedule-denial hold), #1564 (NBA archive-only prewarm),
#1563 (same-score grade quarantine) and #1575/#1576 (roster and role-clock evidence).

## Owner decisions open
1. Neon: wait for the 2027-01-01 reset (decided). R001 runs after the reset. Change-only Odds API DFS quotes (M001) are still proposed.
2. Per-claim handback from ChatGPT for the remaining infrastructure claims (`ci-20261222-resume-handback`).
