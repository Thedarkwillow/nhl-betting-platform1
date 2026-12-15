# Operational briefing — 2026-12-15 (window 2026-12-14 18:45Z → 2026-12-15 18:50Z)

Prepared by claude-infrastructure (scheduled run, 10:45 PT). Evidence only; roadmap checkboxes unchanged.

## Headlines
1. **Both morning Odds API captures verified, 280 credits each, NHL and NBA fully captured.** 6 AM run
   [49558510102](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49558510102): 42 requests, 15 events
   captured with `archiveReadbackVerified=true` (NHL 11/11, NBA 2/2, NFL 2/16). 9 AM run
   [49597828652](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49597828652): 32 requests, 13 events
   (NHL 11/15, NBA 2/2, **NFL 0/16**). 11,592 credits remain after 9 AM; 2,000 reserve kept; `rawRowsPublished=0`.
   Follow-up slot runs returned `scheduled_slot_already_claimed` with 0 credits.
   NFL had no games today; the PR #1125 order captures today's events first (rotating by sport), then later events, so
   Thursday–Sunday NFL events wait for their own game-day slots. Working as designed; watch Thursday's capture.
2. **Props Neon staging intake: no quarantine since #1179.** Every non-skipped run in the window succeeded; runs inside
   protected windows skip as designed. Grades 40,891 → 44,074; qualification runs 18 → 29.
3. **Elite Strikers Discord: 133 messages sent, 0 failed** across 24 `production_delivered` runs; 24 runs had no eligible
   events. **0 qualified recommendations**: the qualification report has 695 slices, 0 qualified.
4. **Owner decisions needed:** none. For information, see the late-cron and challenger-evaluation items below.

## Capture results
| Slot | Run | Result |
|---|---|---|
| 6 AM Odds API | 49558510102 | verified, 15 events (NHL 11, NBA 2, NFL 2), 280 credits; PrizePicks 4,720 / Underdog 2,060 rows archived |
| 9 AM Odds API | 49597828652 | verified, 13 events (NHL 11, NBA 2), 280 credits; PrizePicks 5,252 / Underdog 2,344 rows archived |
| Odds API follow-up slots | 49562644948, 49566902243, 49602152266, 49606382288 | `scheduled_slot_already_claimed`, 0 credits |
| Direct PrizePicks partner receipts | 5 Worker-dispatched runs | all success |
| Native Underdog roster research | 5 Worker-dispatched runs | all success |
| Late morning board recovery | 2 runs | success |
| Sportsbook pre-capture prop prices | 49591215627 | success |

Esports titles (CS2, Valorant, Dota 2, LoL, CoD) were not listed by the Odds API DFS region in either slot.

**Backup crons fired 5–7 hours late again (11:01–13:28Z, 03:01–05:28 PT).** `odds-dfs-board-recovery.yml`,
`native-underdog-morning-identity.yml` and `scheduled-direct-prizepicks-morning.yml` each failed closed as
`outside_original_trigger` / `outside_authorized_run` (failed runs: Odds API 6, PrizePicks 6, Underdog 4; 0 requests, 0 credits). The Cloudflare
dispatcher is the primary trigger and captured every slot. These failures are the guard working, not missed captures.

## Finals, grading and watchdog
- Finals ingestion watchdog: 60 success, 10 cancelled (concurrency supersession), 0 failed since 12:30Z; inside protected
  windows it skips dispatches (`protected_morning_window`) as designed.
- Paper grade performance summary: 6 success, 6 cancelled (superseded), 0 failed since 12:30Z. Run 49607118224: NBA
  secondary threshold ledger 18,052 decided, hit rate 68.5%, 6,781 pending (descriptive only, not promotion-eligible).
- Pending by group in the qualification evidence (run 49607118224), largest first: PrizePicks NFL Demon 2,654;
  PrizePicks NFL Goblin 1,574; PrizePicks Odds API secondary NBA 603; PrizePicks NFL standard 574; Underdog NFL standard 561;
  Underdog NFL native variant 432; Underdog NBA 47. NHL groups have 0 pending. NFL pending is mainly unresolved participation
  (claude-models grading).
- Context holds (18:14Z): 10,661 covered; first-after-freeze hold rule keeps 9,138 (hit rate 51.6%) and holds 1,523.

## Neon (staging branch br-royal-band-beb3c6j5, read-only SQL at 18:50Z)
| Family | Table | Rows |
|---|---|---|
| Native offers / predictions / grades | props.snapshot_documents | 13 |
| | props.offers | 48,699 |
| | props.predictions | 484,413 |
| | props.grades | 44,074 (latest graded_at 10:23Z) |
| | props.qualification_runs / slices | 29 / 15,955 |
| Esports archive | esports_archive.valorant_match_documents | 630 |
| Player stats (Valorant) | esports_stats.matches / match_maps / player_map_stats | 630 / 1,582 / 15,820 |
| Player stats (NBA, migration 006) | sports_stats.nba_games / nba_player_games | 0 / 0 (load dispatches after 11:00 PT) |
| Player stats (NFL, migration 007) | sports_stats.nfl_games / nfl_player_games | 0 / 0 (load dispatches after 11:00 PT) |

Database size **130 MiB** (136,118,272 bytes; 129 MB yesterday evening). Under the 600 MB retention-proposal threshold.
Each scheduled props intake adds one qualification run of about 650 slices. Blocked: NHL player stats (official stats go
only to the private repository; needs a restricted R2 archive from claude-models); CS2, Dota 2, LoL and CoD per-map stats
(not yet in `esports_archive`); sportsbook lines (migration not yet designed).

## Discord (Elite Strikers)
- 73 successful production workflow runs, 10 skipped (protected windows), 0 failed.
- Receipts: 24 `production_delivered` (133 sent, 0 failed), 24 `production_no_eligible_events`. All 12 destinations
  verified (`all_destinations_verified`), `rawRowsPublished=0`, `paidRequests=0`. Goblin sport routing and results
  deliveries were verified by #1193, #1194 and #1196.

## Website
- Deployed mobile verification: the 12:18Z failure (GitHub Pages 503 on `assets/player-profiles.js`) was repaired by
  #1216 (one retry after a Pages 5xx); 7 runs since then, all success. #1214 accepts the empty pre-capture board only
  when the deployed data has 0 rows and the page shows the empty state.
- Publish NHL Dashboard: 16 success, 0 failed since 12:30Z (cancellations are concurrency supersession). Smoke Live NHL
  Dashboard: 12 success. Public research report publisher committing normally.

## Workflow failures and repairs (24 h)
| Workflow | Failures | Status |
|---|---|---|
| Restricted props Neon staging intake | 2 (≤22:45Z Dec 14, grade mismatch) | repaired by #1179; all runs since succeed with 0 quarantine |
| Deployed website mobile verification | 4 (empty board, Pages 503) | repaired by #1214 and #1216; 7 green runs since |
| Model challenger chronological / Full-context challenger V2 evaluation | 3 + 3 (heap) | open PR #1178 (another session, last update 00:09Z) not merged; last failures 10:40Z and 10:44Z. Left to its owner |
| Odds API / PrizePicks / Underdog morning backup crons | 6 / 6 / 4 | late GitHub cron, fail-closed guard, 0 requests (see above) |

Cancellations are concurrency supersessions (Early-line forecasts, Publish NHL Dashboard, Refresh allowlisted NHL rankings,
Finals watchdog, Paper grade summary); the superseding runs succeeded.

## API usage
- Odds API: 560 credits across the 6 AM and 9 AM slots (280 each, the paced cap). 11,883 remaining after 6 AM, 11,592
  after 9 AM. 2,000 reserve intact. No overages and no new subscriptions. PrizePicks and Underdog partner pulls are free.

## PRs merged (24 h)
#1179, #1180, #1182, #1185–#1216 (35 PRs).

## Owner decisions needed
None this window. For information:
- NHL player statistics need a restricted R2 archive from claude-models before they can load into Neon.
- The challenger V2 and chronological evaluation heap failures persist until open PR #1178 is merged by its owner.
