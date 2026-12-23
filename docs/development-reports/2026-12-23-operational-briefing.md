# Operational briefing — 2026-12-23 (window 2026-12-22 18:55Z → 2026-12-23 18:45Z)

Prepared by claude-infrastructure (scheduled run, 10:45 PT). The evidence comes only from read-only GitHub metadata, run logs
and the Neon management API (branch record only). This run made no SQL connections because of the transfer-quota lock. Roadmap checkboxes are unchanged.
Per-workflow counts cover the 1,000 most recent runs (from 08:23Z). Failures were queried by status across the whole window.

## Headlines
1. **Both morning Odds API captures were verified. All 6 captures were NBA.** 6 AM run 51351391485: 18 requests, 280 credits, 6 NBA events
   captured, each with `archiveReadbackVerified=true`. 9 AM run 51389768910: 19 requests, 280 credits, 6 NBA events captured and read back (7 receipts).
   **6,901 credits left** (7,483 yesterday, about 580 a day; monthly reset on Jan 1). There were no NHL games today, so no NHL events were captured.
   All 16 NFL events were `quota_or_provider_stop`: they start Dec 25 or later, and the paced order takes today's events first. This is expected.
   On NFL game days the rotation captures NFL (Dec 21: NFL 1, NHL 5, NBA 3).
2. **The 06:00 PT partner capture failure is fixed and verified.** The three 06 AM runs (51351390967, 51355590436, 51359795967) failed on an
   empty NHL board on a day with no NHL games. claude-models fixed this in #1481 (merged 15:53Z). All three 9 AM runs
   (51389769183, 51394008531, 51398137283) succeeded.
3. **Neon staging is still locked by the free-plan data-transfer quota until 2027-01-01.** Every props intake outside a window fails
   with "exceeded the quota". The latest failure, 51375567375, built 35 documents but did not write them. Branch logical size is **580 MB**
   (579,764,224 bytes), close to the 600 MB mark. Data transfer this month is 5.6 GB. Retention R001 (#1429, owner-approved) runs after the reset.
4. **Watchlist record: every date from 12-13 to 12-23 was recorded in one run** after #1463, #1472 and #1477 (record run 51344166392, 11 min,
   with no time-budget deferrals). The identity read time for 12-22 fell from 317 s to 102 s.
5. **Elite Strikers Discord: 35 successful runs, 0 failed.** Sampled receipt 51344166550 (13:44Z): `production_delivered`,
   `all_destinations_verified`, 197 research watchlist manifests (Standard 99, Goblin 98, all NBA incomplete-context research), 0 failed.
   There were no qualified recommendations.

## Capture results
| Slot | Run | Result |
|---|---|---|
| 6 AM Odds API DFS | 51351391485 | NBA: 6 captured, all read back, 2 `complete_event_exceeds_budget`, 7 stopped at the slot budget. NFL: 16 stopped at the slot budget (future dates). |
| 9 AM Odds API DFS | 51389768910 | NBA: 6 captured, all read back, 3 over budget, 7 stopped at the slot budget. NFL: 16 stopped (future dates). |
| Follow-up DFS slots | 51355590381, 51359795861, 51394008326, 51398136903 | success, `scheduled_slot_already_claimed`, 0 credits |
| Direct PrizePicks partner receipts | 06 AM 3 failed / 9 AM 3 success | see headline 2 |
| Native Underdog roster research | 7 runs | all success |
| Sportsbook pre-capture prices | 2 runs | success |

## Finals, grading and watchdog
- The watchlist record was verified through 12-23 (see headline 4). The latest record run, 51406398414 (18:25Z), succeeded. Two earlier failures
  (51231584467 and 51232027592, around 02:50Z) happened before the hard identity budget in #1457. Every run since then has succeeded.
- The same-score grade job failure handoff (19:45 PT) was closed after recovery (#1451).
- Finals ingestion watchdog: 87 successful runs, 0 failed. The 31 cancellations are concurrency replacements.
- Qualification report: published again after #1475. Paper grade summary 51341815470 reported `published_and_verified`: 1,389 slices, 22 qualified,
  16 beating neutral. The full 8.2 MB copy is archived and a 6.2 MB bounded copy is public.

## Neon sync
No SQL access this run because of the quota lock. The latest row counts are in the 2026-12-22 briefing. Branch logical size is 580 MB (520 MB on Dec 22).
The props batch waiting to be written has 35 snapshot documents, 270,812 offers, 836,021 predictions (494,293 unchanged repeats omitted after #1453),
239,749 grades and 891 qualification slices. 25,272 `secondary_odds_api_row` rows were skipped by design.

## Workflow failures (40 in the window)
| Workflow | Runs | Note | Owner |
|---|---|---|---|
| Restricted props Neon staging intake | 11 | transfer-quota lock (headline 3) | infrastructure (blocked) |
| Neon public report intake | 51237549946 | same lock | chatgpt / infrastructure |
| Early-line forecasts, v3/v5 evaluation, Goblin challenger research | 15 (18:57Z-20:57Z Dec 22) | readGrades stack overflow, fixed by #1420 (20:59Z), later runs succeed | infrastructure (fixed) |
| Independent traditional context readiness | 5 (to 03:34Z) | out of memory, fixed by #1447. All 5 later runs succeed | chatgpt (fixed) |
| Scheduled direct PrizePicks partner receipts | 3 (06 AM) | no NHL games, fixed by #1481 | claude-models (fixed) |
| Goblin watchlist daily record | 2 on main, 1 on a PR branch | fixed before #1457 | infrastructure (fixed) |
| Private pregame NHL freeze, NHL rankings refresh | 51202317126, 51222817456 | single failures, later runs succeed | claude-models / chatgpt |
Cancelled in the 1,000-run sample: about 230, mostly concurrency replacements (watchdog 89, early-line 49, paper summary 37, dashboard 31, regression 31).
No timeouts.

## Website and security
Deployed website mobile verification: 11 success, 4 skipped (protected window). NHL dashboard publish: 13 success, 20 skipped, 5 cancelled. Live smoke:
12 success, 13 skipped. No failures. Public reports carry aggregate counts only.

## PRs merged (81 in the window)
Infrastructure: #1408, #1420, #1425, #1427, #1429, #1434, #1437, #1441, #1444, #1451, #1457, #1463, #1469, #1472, #1477, #1482.
Models: #1406, #1407, #1413, #1424, #1432, #1439, #1443, #1456, #1462, #1466, #1475, #1481. Esports: #1411, #1414, #1416, #1428, #1438,
#1448, #1470, #1480, #1485, #1486. ChatGPT: the rest (about 43), including #1447 (readiness heaps), #1453 (Neon change-only predictions),
#1435 (independent consensus grade job) and NBA ESPN, tracking and NHL PP source repairs.

## Owner decisions open
1. Neon: wait for the 2027-01-01 reset (decided). The branch is at 580 MB. R001 runs after the reset. Further retention or change-only work for Odds API
   DFS quotes (M001) is still proposed.
2. Per-claim handback from ChatGPT for the remaining infrastructure claims (`ci-20261222-resume-handback`).
