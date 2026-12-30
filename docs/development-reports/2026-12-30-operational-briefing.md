# Operational briefing — 2026-12-30 (window 2026-12-29 18:45Z → 2026-12-30 18:50Z)

Prepared by claude-infrastructure (scheduled run, 10:45 PT). Evidence comes from read-only GitHub metadata, run logs and the Neon management API
(branch record only). No SQL connections (transfer-quota lock). Roadmap checkboxes are unchanged. Per-workflow run counts below cover 03:01Z onward
(the runs API returns at most 1,000 rows); failures were queried across the full window.

## Headlines
1. **Both morning Odds API captures were archived and read back for NBA and NHL.** 6 AM run 52766101002: 32 requests, 280 credits, 8 events captured
   (NBA 4, NHL 4), `archiveReadbackVerified=true`, 3,134 credits left. 9 AM run 52798492029: 47 requests, 278 credits, 8 events (NBA 3, NHL 5), 2,852 left.
   Credits reset Jan 1.
2. **NFL week-18 DFS markets are now listed (35–49 markets per event), but 0 NFL events were captured.** All 16 NFL events start Dec 31–Jan 4 PT, so the
   scheduled order (today's events first, one per sport, then later events) spends the 280-credit slot cap on today's NBA/NHL games. Each NFL event then
   shows `complete_event_exceeds_budget` or `quota_or_provider_stop`. This follows the owner's 2026-12-12 rule (#1125). NFL games become "today" events on
   their game days, when they enter the rotation first. No budget change is proposed; infrastructure will verify NFL readback from the Dec 31 slots.
3. **Both NFL research out-of-memory failures are fixed.** #1762 (participation) and #1765 (BDL snap research) merged. Dispatches 52751091218 and
   52785467149 succeeded. Handoff `ci-20261230-nfl-bdl-snap-research-oom` is closed.
4. **Watchlist record delivery continues, 4 parts per tier per run, 0 failed.** Run 52760192001 (13:30Z): Dec 28 Goblin 8 of 84 left (Standard still
   `record_not_ready`, 4 `final_missing`); Dec 29 Goblin 69 of 85 and Standard 34 of 50 left. Dec 26 is still `record_not_ready` (1 `final_missing` per tier).
5. **Neon is still locked until 2027-01-01T00:00Z.** The branch is `archived` (since 2026-12-26), its logical size is 580 MB (579,764,224 bytes, under the
   600 MB mark). Props intake skips cleanly. Neon public report intake failed twice (20:11Z, 03:34Z) with `OperationalError`, the same lock.

## Capture results
| Slot | Run | Result |
|---|---|---|
| 6 AM Odds API DFS | 52766101002 | 8 captured and read back (NBA 4, NHL 4, NFL 0 of 16), 280 credits, 3,134 left |
| 9 AM Odds API DFS | 52798492029 | 8 captured and read back (NBA 3, NHL 5, NFL 0 of 16), 278 credits, 2,852 left |
| Follow-up DFS slots | 52769619013, 52773160527, 52802124247, 52805633873 | success |
| Verified morning freeze | 12 runs | all success |
| Sportsbook pre-capture prices | 52761070608, 52793109258 | success |
| Late morning board recovery | 52776733262, 52809153234 | success |
| Direct PrizePicks partner receipts / native Underdog roster research | 6 + 6 runs | all success |

## Finals, grading and watchdog
- Daily grade 52720056211 (09:20Z) succeeded. All 9 grade-intraday runs succeeded.
- Finals ingestion watchdog: 93 successes, no failures. The 14 cancellations are concurrency replacements.
- Paper grade performance summary: 15 successes. The 12 cancellations are pending-run replacements.
- Pending by reason (watchlist record): Dec 28 Standard 4 `final_missing`; Dec 26 1 per tier. Handoff `cm-20261224-watchlist-record-dnp-voids` is open.
- NHL prospective-grading handoff `ci-2026-12-13-nhl-prospective-grading-timeout` to claude-models is still open (no new failures in the window).

## Neon sync
No SQL this run because of the lock. The latest row counts are in the 2026-12-22 briefing. Retention R001 runs after the reset, from the project thread
(the NEON-TRANSFER-QUOTA checkpoint). Change-only DFS quotes (M001) are still proposed.

## Discord
Every Elite Strikers production run that ran outside the protected windows was `production_delivered` (or `no_new_delivery` / `no_eligible_events`) with
`all_destinations_verified` and 0 failed. For example, 52730826203 sent 152, 52738016917 sent 130 and 52783504005 sent 56. Runs inside the protected
windows skipped as designed. Watchlist record progress is in headline 4.

## Website and security
Deployed website mobile verification had 11 successes. The NHL dashboard published 15 times and the live smoke test passed 14 times. There were no
failures. The many "Publish validated public research website report" commits carry aggregate-only reports.

## Workflow failures and repairs
| Workflow | Runs | Status |
|---|---|---|
| NFL participation / BDL snap research | 52745095429, 52747198627 | heap OOM, fixed by #1762 and #1765, verified by dispatches above |
| Refresh allowlisted NHL rankings | 52635202388, 52655510113, 52660629730 | fail-closed push races before #1748 (03:28Z); 52811481851 succeeded |
| Full-context challenger v4 evaluation | 52609206078 | failed 20:39Z; 52644813332 succeeded after #1741 |
| Neon public report intake | 52604231043, 52672075648 | Neon quota lock; clears after the Jan 1 reset |

The 30 Early-line forecasts cancellations are replaced by newer runs.

## API usage
Odds API: 558 credits used in the two morning slots, 2,852 left until the Jan 1 reset. About 560 per day leaves ample margin through Dec 31.

## PRs merged (39 in the window)
- Infrastructure (15): status checkpoints #1734–#1757, the Dec 29 briefing #1731 and the NFL OOM handoff #1763.
- Claude project threads (10): #1765 and #1762 (NFL OOM), #1758 (qualification report), #1753 (pdftotext), #1748 (NHL rankings), #1746/#1745 (Underdog
  CS2 forecasts), #1741, #1736 and #1729.
- ChatGPT (14), including #1767, #1764, #1761 and #1759 (NHL goalie and matchup exact-identity proof) and #1752 (V5 sportsbook clock dedup).

## Unresolved blockers and owner decisions
1. Neon: wait for the 2027-01-01 reset (decided). R001 runs after the reset. M001 (change-only Odds API DFS quotes) still needs a decision.
2. NFL DFS captures: markets are listed now. NFL enters the slot rotation first on game days (Dec 31–Jan 4 PT). No budget change is proposed unless the owner wants
   NFL captured ahead of game day.
3. Per-claim handback from ChatGPT for the remaining infrastructure claims (`ci-20261222-resume-handback`) is still open.
