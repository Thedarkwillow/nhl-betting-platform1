# Operational briefing — 2026-12-17 (window 2026-12-16 18:45Z → 2026-12-17 18:50Z)

Prepared by claude-infrastructure (scheduled run, 10:45 PT). Evidence only; roadmap checkboxes unchanged. 2,303 workflow runs
in the window (read by time slices through the REST API).

## Headlines
1. **Both morning Odds API captures verified, including Thursday's NFL game.** 6 AM run
   [50071232179](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50071232179): 35 requests, 280 credits,
   10 events captured with `archiveReadbackVerified=true` (NBA 3, NHL 6, NFL 1), 10,714 credits left. 9 AM run
   [50109240876](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50109240876): 27 requests, 280 credits,
   9 events (NBA 3, NHL 5, NFL 1), 10,424 credits left. The NFL event is the 2026-12-18 01:15Z kickoff (PR #1125 rotation works).
2. **No late GitHub backup-cron failures this window** (yesterday: 6 fail-closed runs). The Cloudflare dispatcher drove every slot.
3. **Pregame snapshot is the open risk.** The 07:45 PT `Challenger pregame predictions` run
   [50092432540](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50092432540) still has 3 of 4 v2/v4 shards
   running after ~3 h (300-minute shard limit from #1247). The 10:45 PT run 50129855732 exists and is queued behind it, as #1253
   intended. Yesterday's Dec 16 NBA/NHL slate got no snapshot predictions, so it cannot be graded (see Grading).
4. **Elite Strikers Discord: 183 messages sent, 0 failed** across 30 `production_delivered` receipts, 9
   `production_no_eligible_events`; every receipt `all_destinations_verified`, `rawRowsPublished=0`. **0 qualified
   recommendations** (qualification run 67, 11:55Z: 650 slices, 0 qualified).
5. **Neon staging 380 MiB (398,827,520 bytes)** of the 1 GiB branch limit; +19 MiB in 24 h, mostly props predictions.
   Retention options remain open for the owner (below).

## Capture results
| Slot | Run | Result |
|---|---|---|
| 6 AM Odds API | 50071232179 | verified, 10 events (NBA 3, NHL 6, NFL 1); NFL 15 + NHL 2 stopped at the paced slot budget; 5 `not_listed_by_provider` |
| 9 AM Odds API | 50109240876 | verified, 9 events (NBA 3, NHL 5, NFL 1); NFL 15 + NHL 10 stopped at the slot budget; 1 NHL `no_dfs_player_markets_seen` |
| Follow-up slots | 50075351136, 50079542754, 50113530266, 50117632556 | `scheduled_slot_already_claimed`, 0 credits |
| Direct PrizePicks partner receipts | 6 Worker-dispatched runs | all success |
| Native Underdog roster research | 6 Worker-dispatched runs | all success |
| Late morning board recovery | 50083762160, 50121705470 | success |
| Sportsbook pre-capture prop prices | 50065371769, 50102865281 | success; Neon load for 2026-12-17 runs after 11:00 PT |

## Finals, grading and watchdog
- Finals ingestion watchdog: 165 success, 0 failed (42 cancelled by concurrency supersession).
- Paper grade performance summary: 23 success, 0 failed (20 cancelled, superseded).
- Props Neon intake: 22 success, 1 failed (07:15Z, `props_batch_failed`/`unclassified`, next run green), 24 skipped
  (`protected_capture_window`, by design). Latest written run: `quarantined: {}`.
- Ungraded offers by reason (latest batch diagnostics, #1258): `2026-12-16.json:pending` 20,123,
  `2026-12-17-intraday-0030.json:pending` 16,006, `2026-12-16.json:tie` 232. The pending offers are NFL week 15 and a few NHL
  Dec 18 games (future). Dec 15 NBA/NHL offers are graded 95–99%. props.grades 52,751; latest `graded_at` 2026-12-16T07:23Z.
  No Dec 16 NBA/NHL grades will appear: no pregame snapshot predictions exist for that slate (07:45 PT run cancelled at 6 h,
  no 10:45 PT run; fixed forward by #1247 and #1253).
- 232 `tie` outcomes stay ungraded because the batch accepts only `push`; any mapping needs a reviewed change (not made).
- Early-line forecasts: 14 success, 0 failed (61 cancelled by the non-preempting queue, known pattern).

## Neon (staging branch br-royal-band-beb3c6j5, read-only SQL, live-tuple counts)
| Family | Table | Rows |
|---|---|---|
| Native offers / predictions / grades | props.snapshot_documents / offers / predictions / grades | 18 / 69,437 / 687,123 / 52,751 |
| Qualification | props.qualification_runs / slices | 67 / 40,655 |
| Esports (Valorant) | esports_stats.matches / match_maps / player_map_stats | 630 / 1,582 / 15,820 |
| NBA player stats (official web finals) | nba_web_games / team / player | 3,709 / 7,418 / 79,928 |
| NHL player stats | nhl_games / team / skater / goalie | 3,926 / 7,852 / 93,743 / 8,304 |
| NFL player stats | nfl_games / team / player | 1,281 / 2,562 / 85,805 (live-tuple estimate) |
| Sportsbook pre-capture quotes | precapture_events / player_prop_quotes | 173 / 10,543 (2026-12-17 load pending) |
| Odds API DFS quotes | odds_api_dfs_events / quotes | 222 / 159,733 (2026-12-17 load pending) |

Database 380 MiB; Dec 16: 361 MB at 19:45Z. Largest tables: props.predictions 116 MiB, odds_api_dfs_quotes 107 MiB.
Still blocked: CS2, Dota 2, LoL and CoD per-map statistics (not in `esports_archive`); NHL/NBA daily top-ups add no games
until finals are re-observed ≥72 h after start (`ci-2026-12-16-final-stats-reobservation`, claude-models).

## Discord
- Elite Strikers production alerts: 55 success, 20 skipped (protected windows), 1 cancelled, 0 failed. Receipts as above;
  the remaining successful runs printed no delivery receipt (no delivery attempted).
- Project Discord research alerts: 36 success, 20 skipped, 0 failed (research channel, separate from Elite Strikers).
- Standard watchlist routing by NBA, NHL, NFL and results (#1251) merged 00:46Z.

## Website
- Deployed website mobile verification: 18 success, 0 failed, 12 skipped (windows). Smoke Live NHL Dashboard 32 success,
  0 failed. Publish NHL Dashboard 39 success, 0 failed (83 cancelled by supersession). Public research report publisher
  committing normally.

## Workflow failures (24 h, 10 runs)
| Workflow | Failures | Status / owner |
|---|---|---|
| Verified morning paper calibration | 4 (3 owner dispatches 09:20–09:40Z, schedule 17:21Z) | grade step exits 1 after tests pass; claude-models |
| NFL archived pregame forecast and finals grading | 1 (17:19Z) | "NFL source refresh incomplete", prior archives retained (fail-closed); claude-models |
| Private witnessed forecast cohort grading | 1 (13:41Z) | "failed closed", no reason printed; watching the 22:35Z run; claude-models |
| Audit retained morning prop evidence | 1 (22:22Z Dec 16) | heap OOM; bounded by #1250 (00:26Z) |
| Full-context challenger v4 | 1 (06:55Z) | network fetch terminated; later runs green |
| Restricted props Neon intake | 1 (07:15Z) | one-off, next run green |
| Refresh allowlisted NHL rankings | 1 (02:02Z) | push race, later runs green |

## API usage
- Odds API: 560 credits (280 + 280) in the two scheduled slots; 10,424 remaining at 17:05Z, 2,000 reserve intact. No overages,
  no new subscriptions. PrizePicks and Underdog partner reads are free. Neon loads made 0 paid requests.

## PRs merged (24 h)
#1245–#1262 (17 PRs), including #1247 (V4 shard 300 min), #1250 (audit memory bound), #1251 (Standard watchlist routes),
#1253 (10:45 PT snapshot queue), #1258 (props batch diagnostics), #1260 (Goblin tier report time and R2 retry).

## Owner decisions needed
- **Neon retention (decision before 600 MB):** 380 MiB used, about +19 MiB a day at the current rate (≈10 days to 600 MB).
  Options: (a) keep everything and move to a paid plan (not proposed without your approval); (b) keep only the latest
  qualification run's slices plus monthly summaries; (c) store predictions only for offers that were graded or qualified
  (predictions are the largest table); (d) keep Odds API DFS quotes for the last 30 days in Neon, older ones in archive
  storage only. No action taken.
