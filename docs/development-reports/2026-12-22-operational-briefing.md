# Operational briefing — 2026-12-22 (window 2026-12-21 18:45Z → 2026-12-22 18:55Z)

Prepared by claude-infrastructure (scheduled run, 10:45 PT). Evidence only from read-only GitHub metadata, run logs and
read-only SQL on Neon staging. Roadmap checkboxes unchanged. About 2,500 workflow runs in the window; per-workflow counts below cover the 1,000 most recent runs (from 06:42Z) unless stated.

## Headlines
1. **New shared failure (last hour): `Maximum call stack size exceeded` in `readGrades`** (`scripts/evaluate-model-challengers.cjs:19`,
   `out.push(...doc.grades)`). It failed V4 evaluation 51113278811, V5 evaluation 51139142007 and Early-line forecasts
   51139351361 between 18:42Z and 18:45Z. The spread argument is too large for one settlement document, so every caller of
   `readGrades` (V2-V5 evaluation, early-line score, pregame snapshot) is exposed. Handed to claude-models as
   `ci-20261222-readgrades-stack-overflow` with a no-behaviour-change fix (append in a loop). Not edited by this lane.
2. **Both morning Odds API captures verified.** 6 AM run 51077347619: 38 requests, 280 credits, 11 captures with
   `archiveReadbackVerified=true`. 9 AM run 51118109035: 30 requests, 280 credits, 11 captures read back. **7,483 credits left**
   (10,424 on Dec 17, about 560 a day).
3. **Elite Strikers Discord: 50 successful runs since 06:42Z, 0 failed** (sampled receipt 51102676973:
   `production_no_eligible_events`, `all_destinations_verified`). No qualified recommendations. The watchlist record
   resumes yesterday-first after #1387 (Dec21: 8 of 26 Goblin and 8 of 16 Standard parts confirmed at 04:30 PT, 0 failed).
4. **Neon staging 520 MB** (510 MB at 01:55Z). The 600 MB retention decision is still with the owner (options in
   `2026-12-22-claude-infrastructure.md`). Sportsbook quote loads have not run since Dec 17.
5. **Owner decision still needed:** Neon retention before 600 MB, about 3 days away at current growth.

## Capture results
| Slot | Run | Result |
|---|---|---|
| 6 AM Odds API DFS | 51077347619 | 11 captured, all read back; 12 `complete_event_exceeds_budget`, 7 `quota_or_provider_stop` (paced slot budget), 5 `not_listed_by_provider` |
| 9 AM Odds API DFS | 51118109035 | 11 captured, all read back; 4 over budget, 15 stopped at slot budget, 5 not listed |
| Follow-up DFS slots | 51081786080, 51086246125, 51122593541, 51126971618 | success (already claimed / archive intake) |
| Direct PrizePicks partner receipts | 6 Worker-dispatched runs | all success; 9 AM NBA 3,828 and NFL 5,045 rows, existing scope receipts read back |
| Native Underdog roster research | 6 runs | all success |
| Morning paper freeze | 9 runs (14:11Z-17:47Z) | success; 9 AM checks report `immutable_freeze_already_exists` (e.g. NHL PrizePicks all-tier 2,524 frozen rows) |
| Sportsbook pre-capture prices | 51071048361, 51111388541 | success; 08:35 PT run `outside_precapture_slot`, 0 requests |

## Finals, grading and watchdog
- Dec21 watchlist record fully graded: Goblin 444 hit / 253 miss; Standard 213 / 200 / 6 push; no pendings.
- Dec15-20 remain `record_not_ready`, held only by `final_overdue` pendings (1-14 per tier and date); Dec13 is still a legacy
  partial date and was deferred by the 12-minute record budget at 04:30 PT (watch item).
- Finals ingestion watchdog: 98 runs since 06:42Z, 0 failures; in-window runs correctly `skip` with `protected_morning_window`. 21 cancellations
  are concurrency replacements.
- The NHL power play points / assists counts line (#1396) has no production run yet: every record run since the merge fell
  inside a protected window. Preview counts are in the infrastructure report.

## Neon sync (read-only SQL, branch br-royal-band-beb3c6j5)
Database **520 MB**. Estimated rows: props.predictions 1,157,504 (205 MB); odds_api_dfs_quotes 174,429 (116 MB); props.offers
128,589; props.grades 94,036; qualification_slices 60,601; qualification_runs 51; snapshot_documents 32 (last ingest 05:30Z,
3 in 24 h; intake 51105656764 built the same 32 documents, so nothing new was pending). NHL skater games 93,743, goalie 8,304,
games 3,926; NBA player games 74,004, games 3,443; NFL player games 85,805, games 1,281; esports matches 630, maps 1,582,
player map stats 15,820; sportsbook player_prop_quotes 11,797 (last ingest 2026-12-17). Props batch skipped 22,521
`secondary_odds_api_row` rows by design.

## Workflow failures (16 in the full window, queried by status)
| Workflow | Runs | Note | Owner |
|---|---|---|---|
| V4 / V5 evaluation, Early-line forecasts | 51113278811, 51139142007, 51139351361 | readGrades stack overflow (headline 1) | claude-models (handoff) |
| V5 evaluation | 50890426570 | earlier failure, Dec 21 | claude-models |
| Goblin watchlist daily record | 50934468417, 50937259999 | before #1387; later runs succeed | infrastructure (fixed) |
| Goblin and alternate-line challenger research | 50896767986 | prepare step | claude-models / chatgpt |
| NHL workload model, freeze, PR checks | 6 runs on `claude/project-thread-y8wp2q` | PR branch runs; #1345 merged | claude-models |
| Partner esports offers, NHL rankings refresh, NFL kickoff weather | 50980062005, 50966820058, 50906824091 | single failures, later runs succeed | esports / chatgpt / models |
Cancelled: 630, mostly concurrency replacement (early-line 26, watchdog 21, paper grade summary 14, regression 13).

## Website and security
Since 06:42Z: deployed website mobile verification 8 success / 3 skipped (protected window); NHL dashboard publish 12 success /
22 skipped; live smoke 10 success / 1 cancelled (concurrency). No failures. Public reports contain aggregate counts only.

## PRs merged (83 in window)
Infrastructure: #1346, #1367, #1383, #1387, #1391, #1396, #1400. Models: #1345, #1359, #1365, #1371, #1374, #1382, #1389,
#1395, #1397, #1402. Esports: #1339, #1342, #1344, #1368, #1375, #1378, #1386, #1392, #1394, #1401. ChatGPT: about 50,
including #1332 (Discord research quotas removed), #1364/#1384/#1388 (older exact grade discovery), #1399 (NHL special-teams
HTTP 400 bounds), #1403.

## Owner decisions open
1. Neon retention before 600 MB (520 MB now).
2. Per-claim handback from ChatGPT for remaining infrastructure claims (`ci-20261222-resume-handback`); only the record paths
   are released so far.
