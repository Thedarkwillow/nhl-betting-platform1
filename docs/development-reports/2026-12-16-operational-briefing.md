# Operational briefing — 2026-12-16 (window 2026-12-15 19:00Z → 2026-12-16 20:00Z)

Prepared by claude-infrastructure (scheduled run, 11:45 PT). Evidence only; roadmap checkboxes unchanged.

## Headlines
1. **Both morning Odds API captures verified.** 6 AM run
   [49815155216](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49815155216): 23 requests, 280 credits,
   9 events captured with `archiveReadbackVerified=true` (NBA 5, NHL 4; PrizePicks 5,862 / Underdog 1,528 rows), 11,293 credits
   left. 9 AM run [49854511380](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49854511380): 53 requests,
   268 credits, 8 events (NBA 4, NHL 4; PrizePicks 5,183 / Underdog 1,397 rows), 11,015 credits left. 2,000 reserve intact.
   Direct PrizePicks receipts, native Underdog roster and Odds API recovery succeeded in every Worker-dispatched slot.
2. **Paper settlement read failures repaired.** From 09:32Z to 12:32Z every reader of `morning/paper-cal-v1/assessments`
   failed (`r2_object_too_large` / `unclassified`). claude-models' ranged-read repair #1243 (merged 12:32Z) fixed them:
   early-line forecasts succeed again from 13:42Z, challenger v3/v4 at 17:43Z/17:46Z, paper grade summary at 17:49Z.
3. **Neon staging now holds NBA, NHL and NFL player game statistics and both sportsbook families:** 3,709 NBA games
   (79,928 player rows), 3,926 NHL games (93,743 skater + 8,304 goalie rows), 1,281 NFL games (85,826 player rows).
   Database 361 MB of the 1 GiB branch limit (130 MiB on Dec 15, before the statistics backfills).
4. **Elite Strikers Discord: 226 messages sent, 0 failed** across 32 `production_delivered` runs; 14 runs had no eligible
   events. **0 qualified recommendations** (latest qualification run 18:43Z: 650 slices, 0 qualified).
5. **Owner decisions needed:** retention planning (see Neon). Database growth is mostly the one-time statistics backfill; the daily increment is small,
   but the 600 MB proposal threshold is now about 230 MB away.

## Capture results
| Slot | Run | Result |
|---|---|---|
| 6 AM Odds API | 49815155216 | verified, 9 events (NBA 5, NHL 4), 280 credits; NFL events (16) and 7 NBA events stopped at the paced slot budget (`quota_or_provider_stop`) |
| 9 AM Odds API | 49854511380 | verified, 8 events (NBA 4, NHL 4), 268 credits; 8 NHL events had no DFS player markets yet; 9 NBA and 16 NFL `complete_event_exceeds_budget` |
| Follow-up slots | 49819363982, 49823613081, 49858904608, 49863154564 | `scheduled_slot_already_claimed`, 0 credits |
| Direct PrizePicks partner receipts | 6 Worker-dispatched runs | all success |
| Native Underdog roster research | 6 Worker-dispatched runs | all success |
| Late morning board recovery | 49867321281 | success |
| Sportsbook pre-capture prop prices | capture date 2026-12-16 | 20 documents (2 slots) archived; loaded to Neon this run |

No NFL games today; NFL events for Thursday onward wait for their game-day slots under the PR #1125 rotation (as designed).

**Late GitHub backup crons again (07:49–08:08Z, 23:49–00:08 PT):** Odds API 2, PrizePicks 2, Underdog 2 runs failed closed
(`outside_authorized_run` / `outside_original_scheduled_window` / `outside_original_trigger`), 0 requests, 0 credits; one
Odds API backup recognised the existing verified capture (`late_schedule_existing_verified_capture`). The Cloudflare dispatcher
is the primary trigger and captured every slot.

## Finals, grading and watchdog
- Finals ingestion watchdog: ≥164 success, 0 failed (36 cancelled by concurrency supersession).
- Paper grade performance summary: 30 success, 8 failed (09:32–12:05Z, settlement read failures, repaired by #1243), 24
  cancelled (superseded). Last success 17:49Z.
- Props Neon intake: 24 success, 0 failed, 35 skipped (protected windows, by design); `quarantined: {}` on the checked runs.
  props.grades 52,751, latest `graded_at` 07:23Z (overnight finals; today's games are not final yet).
- Early-line forecasts: 11 failures (10:12–12:27Z, same settlement read cause); successes since 13:42Z. Pending runs are
  cancelled by the non-preempting concurrency queue (known pattern).
- NFL weekly snap research (`nfl-participation-research.yml` 49832852836, `nfl-bdl-snap-research.yml` 49834674863) failed
  with a 4 GB Node heap OOM reading 45 days of settlement documents; recorded for claude-models (`cm-settlement-read-guard`).

## Neon (staging branch br-royal-band-beb3c6j5, read-only SQL)
| Family | Table | Rows |
|---|---|---|
| Native offers / predictions / grades | props.snapshot_documents / offers / predictions / grades | 16 / 61,434 / 607,157 / 52,751 |
| Qualification | props.qualification_runs / slices | 49 / 28,955 |
| Esports (Valorant) | esports_stats.matches / match_maps / player_map_stats | 630 / 1,582 / 15,820 |
| NBA player stats (official nba.com finals, migration 011) | nba_web_games / team / player | 3,709 / 7,418 / 79,928 |
| NHL player stats (migration 010) | nhl_games / team / skater / goalie | 3,926 / 7,852 / 93,743 / 8,304 |
| NFL player stats (migration 007) | nfl_games / team / player | 1,281 / 2,562 / 85,826 |
| Sportsbook pre-capture quotes | precapture_events / player_prop_quotes | 173 / 10,543 (+20 / +1,230 today, run 49888634974) |
| Odds API DFS quotes | odds_api_dfs_events / quotes | 222 / 159,733 (+17 / +13,970 today, run 49889201474) |

Database size **361 MB** (378,445,824 bytes) of the 1 GiB branch limit; 130 MiB on Dec 15 before the statistics backfills. Daily NHL/NBA top-ups added no games: recent finals are observed only within hours of the game, and
the loaders accept only observations ≥72 h after start (settled rule, unchanged). Re-observation requested from claude-models
(`ci-2026-12-16-final-stats-reobservation`). Blocked: CS2, Dota 2, LoL and CoD per-map statistics (not yet in `esports_archive`); NBA
`cdn.nba.com` collector (HTTP 403, handoff `ci-2026-12-15-nba-boxscore-collector-403`; the official-web archive covers it).

## Discord (Elite Strikers)
- `discord-bot-destinations.yml`: 64 success, 16 skipped (protected windows), 0 failed.
- Receipts: 32 `production_delivered` (226 sent, 0 failed), 14 `production_no_eligible_events`; `all_destinations_verified`
  on 46 runs, `rawRowsPublished=0`. Rolling watchlist results (#1245, owner request) merged 18:58Z; receipts are verified by
  the session that owns it.

## Website
- Deployed mobile verification: 18 success, 0 failed, 8 skipped (windows). Publish NHL Dashboard and Smoke Live NHL Dashboard
  succeeded; cancellations are concurrency supersession. Public research report publisher committing normally.

## Workflow failures and repairs (24 h)
| Workflow | Failures | Status |
|---|---|---|
| Early-line forecasts | 11 | settlement read size guard; repaired by #1243 |
| Paper grade performance summary | 8 | same; repaired by #1243 |
| Verified morning paper calibration | 3 | owner-dispatched, `participation_resolution_failed` (09:20–09:40Z); claude-models |
| Full-context challenger v2 / v3 / v4, chronological, Goblin/alternate challenger | 2 / 3 / 1 / 2 / 2 | same read failure; v3/v4 green since 17:43Z |
| NFL snap research (2 weekly jobs) | 2 | heap OOM; claude-models |
| Morning backup crons | 6 | late GitHub cron, fail-closed, 0 requests |
| Refresh allowlisted NHL rankings | 1 | push race, superseded by next success |

## API usage
- Odds API: 548 credits (280 + 268) across the 6 AM and 9 AM slots; 11,015 remaining, 2,000 reserve intact. No overages, no
  new subscriptions. PrizePicks and Underdog partner reads are free. Neon loads made 0 paid requests.

## PRs merged (24 h)
#1178, #1181, #1218–#1245 (30 PRs).

## Owner decisions needed
- **Neon retention (information now, decision before 600 MB):** 361 MB used. Options to choose from later: (a) keep
  everything and move to a paid plan (not proposed without your approval); (b) keep structured statistics but stop storing
  per-run qualification slices older than 30 days (≈650 rows/run); (c) store predictions only for offers that were graded
  or qualified. No action taken.
