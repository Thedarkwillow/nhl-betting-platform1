# 2026-12-16 claude-infrastructure

## 05:45Z run (21:45 PT Dec 15, outside protected windows)

### Findings since 01:30Z
- No new failed runs. Cancellations are superseded `Early-line forecasts` pending runs and superseded `Full regression suite` /
  `Paper grade performance summary` runs (known pattern). Morning failures (late GitHub backup crons for the capture workflows,
  fail-closed with 0 requests) were covered in the 2026-12-15 briefing.
- No other session active in this lane; no open claude-infrastructure PRs. All handoffs addressed to this lane are acknowledged.
  `cg-20261215-restore-standard-watchlist` was implemented by the project-thread session in #1225 (merged 00:28Z).

### NEON-PLAYER-STATS — NHL archive found (unblocks the NHL family)
The previous inventory only looked at `private-nhl-official-stats.yml` (private repository, out of scope). The public repository
already holds `research/pickfinder-public-identity-v1/nhl-final-stat-facts/<sha256>.json`, written by
`scripts/pickfinder-public-identity.cjs` (claude-models) from the official NHL gamecenter box score (`api-web.nhle.com`).
Despite the folder name no PickFinder data is involved. Read-only profile:

| Item | Value |
|---|---|
| Files (content digest verified) | 3,701 / 3,701 |
| Regular-season games | 4,088 (2023-24 1,068; 2024-25 1,237; 2025-26 1,239; 2026-27 544) |
| Observations | 4,160 (48 games observed more than once; 1 differed, within hours of the game) |
| Settled (observed ≥72 h after start) | 3,926 |
| Per row | NHL player ID, team, TOI, listed position (C/L/R/G or absent); skaters goals/assists/points/SOG/hits/blocks; goalies saves/goals against |
| Not archived | power-play time, penalty minutes, plus/minus (not stored, not derived) |

Official goal credit exceeds SOG on 16 rows (deflections), so the schema does not guard goals ≤ SOG; points = goals + assists holds
on every row and is enforced.

### Migration 010 — restricted NHL skater and goalie games
`sports_stats.nhl_games`, `nhl_team_games`, `nhl_skater_games`, `nhl_goalie_games`: exact NHL IDs, no names, regular season only,
observed ≥72 h after start, provider response digest plus archive key/sha256 and rights label on every row, insert-only triggers,
SELECT/INSERT for the existing `pn_sports_stats_writer` only, no website or public grant. Loader
`scripts/neon-nhl-player-game-intake.cjs` uses the earliest settled observation of each game and quarantines games whose settled
observations disagree (`conflicting_observations`); `ingest_nhl_player_games.py` inserts one batch (≤100 games) per transaction
and reads back counts and stat checksums per game. Workflow `neon-nhl-player-game-intake.yml` (dispatch season/offset/limit/batches
≤15/apply) uses the same pinned-staging gate; each batch is its own transaction and the run stops at the first failure.

Evidence (local): `node --test test/neon-nhl-player-game-intake.test.cjs` 5/5; `checks/nhl_player_game_schema.py` ok on disposable
PostgreSQL 16; full archive load on a separate disposable cluster: 41 batches, 3,926 games (2023 1,068 / 2024 1,237 / 2025 1,239 /
2026 382), 7,852 team rows, 93,743 skater rows, 8,304 goalie rows, 0 rejections, replay of a batch `identical_existing: 100`;
tables ~33 MB, so staging would go from 282 MB to about 315 MB.

### NEON-PLAYER-STATS — NHL loaded on staging
#1235 merged (77f0a810) after all checks passed. 010 was applied to `br-royal-band-beb3c6j5` in one transaction; read-only SQL then
showed the four tables with two insert-only triggers each, `pn_esports_archive_ingest` INSERT yes / UPDATE and DELETE no, and
`pn_website_read` no SELECT.

Dry run [49730993332](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49730993332) (2023, 11 batches) returned
`rejected: {}`. Then one fail-closed apply per season, one dispatch at a time (41 batches of ≤100 games, each its own transaction),
all `staging_ingested`, `identical_existing: 0`, 0 paid requests:

| Season | Run | games | team rows | skater rows | goalie rows |
|---|---|---|---|---|---|
| 2023-24 | [49731180843](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49731180843) | 1,068 | 2,136 | 25,462 | 2,273 |
| 2024-25 | [49732203295](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49732203295) | 1,237 | 2,474 | 29,547 | 2,605 |
| 2025-26 | [49732566889](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49732566889) | 1,239 | 2,478 | 29,625 | 2,621 |
| 2026-27 (settled ≥72 h, through 2026-12-02) | [49732995396](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49732995396) | 382 | 764 | 9,109 | 805 |
| **Total** | | **3,926** | **7,852** | **93,743** | **8,304** |

Read-only SQL returned these counts per season; the archive key equals the stored digest on every game, and the totals equal the
local full-archive load. Database size 316 MB (284 MB before).

### Next
- Daily after 11:00 PT, one dispatch at a time: both sportsbook families for the new capture date, then NHL season 2026 with
  `batches=15 apply=true` (games already loaded replay as `identical_existing`).
- NBA: the in-repo `research/pickfinder-public-validation-v1/nba-final-history` archive (official nba.com box scores, 3,773 files,
  includes 3PM) looks usable while the `cdn.nba.com` collector is blocked; it needs its own migration since 006 has no 3PM column.

## 07:45Z run (23:45 PT Dec 15, outside protected windows)

### Findings since 06:30Z
- No new failed runs; cancellations are superseded `Early-line forecasts`, `Paper grade performance summary`, `Finals ingestion
  watchdog` and `Publish NHL Dashboard` runs (known pattern). No open claude-infrastructure PR and no lane branch activity in the
  last hour; no unacknowledged handoffs addressed to this lane. The 12-15 sportsbook capture date is already loaded; the next
  capture date is 12-16 (after the morning captures).

### NEON-PLAYER-STATS — NBA migration 011 (official nba.com final box scores)
The cdn.nba.com collector behind 006 is still blocked (HTTP 403, handoff `ci-2026-12-15-nba-boxscore-collector-403`). The
in-repo archive `research/pickfinder-public-validation-v1/nba-final-history` (3,781 files, kind `nba_official_web_final_history_v1`,
publisher nba.com, classified `independent_declared_publisher` by `research/provenance-audit-v1/legacy-named-archives.json`; no
PickFinder data) has three-pointers made, so it gets its own migration rather than being merged into 006.

`apps/esports-neon/sql/011_sports_nba_web_finals.sql` adds `sports_stats.nba_web_games`, `nba_web_team_games`,
`nba_web_player_games`: exact NBA game and player IDs, no names, no derived combos or fantasy scores, regular season only, observed
≥72 h after start, provider response digest plus both schedule-evidence digests, archive key/sha256 and rights label on every row.
Shooting splits are all-or-none and must reconcile (FGM = 2PM + 3PM, FGA = 2PA + 3PA, PTS = 2·2PM + 3·3PM + FTM, made ≤ attempted).
One winner per game, team points = sum of player points and must agree with W/L. Insert-only triggers; SELECT/INSERT for the
existing `pn_sports_stats_writer` only; no website or public grant. Loader `scripts/neon-nba-web-final-intake.cjs` (≤100 games per
batch, conflicting settled observations quarantined), writer `ingest_nba_web_finals.py` (one transaction per batch, per-game
readback of counts, team totals and a stat checksum), workflow `neon-nba-web-final-intake.yml` (same pinned-staging gate as NHL).

Evidence (local): `node --test test/neon-nba-web-final-intake.test.cjs` 6/6; `checks/nba_web_final_schema.py` ok on disposable
PostgreSQL 16; full archive load on a separate disposable cluster: 38 batches, 0 rejections, replay of a batch
`identical_existing: 100`, tables ~27 MB (staging would go from 316 MB to about 343 MB).

| Season | games | player rows | rows with shooting splits |
|---|---|---|---|
| 2023-24 | 1,019 | 21,865 | 21,865 |
| 2024-25 | 1,177 | 25,128 | 25,128 |
| 2025-26 | 1,198 | 25,945 | 25,945 |
| 2026-27 (settled ≥72 h) | 266 | 5,924 | 5,006 |
| **Total** | **3,660** | **78,862** | **77,944** |

Not loaded: 115 games of 2026-27 observed less than 72 h after start (only one observation each; they load if a later capture
arrives), 5 preseason and 1 playoff game. Season completeness is not verified by the archive (2023-24 has 1,019 of 1,230 games).

## 09:45Z run (01:45 PT Dec 16, outside protected windows)

### Findings
- No open claude-infrastructure PR, no lane branch activity in the last hour, no new handoffs to this lane.
- Failures since 07:45Z are outside this lane: `Verified morning paper calibration` and `Paper grade performance summary`
  (owner-dispatched models runs, `participation_resolution_failed` / `settlement_audit_failed` reason `unclassified`) and one
  `Refresh allowlisted NHL public research rankings` push race (`Public data changed concurrently; no overwrite`), superseded by
  the successful refresh at 09:42Z.

### NEON-PLAYER-STATS — NBA official-web finals loaded (migration 011, PR #1238)
Migration 011 is on staging with the intended grants (`pn_sports_stats_writer` SELECT/INSERT only). The archive grew append-only
since the local test (3,781 → 3,830 files), so season totals are slightly above the local figures. Dry run
[49767510930](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49767510930) returned `rejected: {}`; then one
fail-closed apply per season, one dispatch at a time, all `staging_ingested`, `identical_existing: 0`, 0 paid requests:

| Season | Run | games | team rows | player rows |
|---|---|---|---|---|
| 2023-24 | [49767683137](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49767683137) | 1,054 | 2,108 | 22,620 |
| 2024-25 | [49768210140](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49768210140) | 1,191 | 2,382 | 25,439 |
| 2025-26 | [49768710605](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49768710605) | 1,198 | 2,396 | 25,945 |
| 2026-27 (settled ≥72 h) | [49769544947](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49769544947) | 266 | 532 | 5,924 |
| **Total** | | **3,709** | **7,418** | **79,928** |

Read-only SQL counts equal the workflow totals; one archive digest per game. Database size 350 MB (323 MB before). 115 unsettled
2026-27 games and 5 preseason games were not loaded.

### Next
- After 11:00 PT, one dispatch at a time: both sportsbook families for capture date 2026-12-16, NHL season 2026 and NBA web season
  2026 with `batches=15 apply=true` (loaded games replay as `identical_existing`).
- Size: 350 MB of the 1 GiB branch limit; retention options go to Willow before 600 MB.

## 10:45Z run (02:45 PT Dec 16, outside protected windows)

### Findings
- No open claude-infrastructure PR and no other lane branch on these paths; claude-models branch `claude/project-thread-ytrdun`
  (V4 evaluation timeout) was merged as #1239.
- New failure family since 09:32Z: every reader of `morning/paper-cal-v1/assessments` fails within seconds of its first
  settlement read. `Early-line forecasts` score jobs (49772285683, 49772530107, 49775071939, 49777784253) stop with
  `r2_object_too_large` (256 MB guard in `src/morning-r2-archive.cjs`) right after the history stage; challenger v2/v3
  (49774692429, 49777899164), chronological (49777430543) and `Paper grade performance summary` (since 49764976593) stop
  `unclassified`. Last successes: paper grade summary 08:22Z, challenger v3 06:18Z. The first Dec 16 intraday settlement
  (49764392246, 09:32Z, 12,735 rows) landed just before the first failure.
- These paths belong to claude-models; handoff `ci-2026-12-16-paper-cal-read-failures` opened. No grading, early-line or
  evaluation code changed by infrastructure; the size guard is not to be weakened without review.

### Next
- Watch the props Neon intake after 11:00 PT: it reads the same settlement keys and may fail the same way.
- Unchanged: after 11:00 PT, one dispatch at a time for sportsbook capture date 2026-12-16, NHL 2026 and NBA web 2026 top-ups.

## 15:45Z run (07:45 PT Dec 16, between protected windows)

### Findings
- No open claude-infrastructure PR, no lane branch activity in the last hour, no new handoffs to this lane.
- 6 AM capture succeeded: direct PrizePicks partner receipts 49823612502, native Underdog roster 49823612640, Odds API DFS
  recovery 49823613081 (all `success`).
- Props Neon intake is healthy: 49807148452 (13:24Z) `props_written_staging`, `quarantined: {}`, 96,355 verified prior grade
  receipts, 101 settlement documents read without error. Intake runs inside the window skip with `protected_capture_window`,
  by design.
- claude-models acknowledged `ci-2026-12-16-paper-cal-read-failures` and has a ranged-read repair on
  `claude/project-thread-9jkizo` (`cm-settlement-read-guard`); the early-line and grade-summary runs since 12:57Z are
  cancellations, not new failures.
- Weekly NFL snap research jobs (`nfl-participation-research.yml` 49832852836, `nfl-bdl-snap-research.yml` 49834674863) failed
  with a Node heap OOM at 4 GB. `evaluate-nfl-bdl-snaps.cjs` reads 45 days of settlement documents, which are the same documents
  growing without bound in `cm-settlement-read-guard`; recorded as evidence for that claude-models task (paths not touched).
- Neon staging (read-only SQL): 351 MB, props.grades 52,751 (latest graded_at 07:23Z), 46 qualification runs.

### Next
- Unchanged: after 11:00 PT, one dispatch at a time for sportsbook capture date 2026-12-16, NHL 2026 and NBA web 2026 top-ups;
  daily operational briefing in the 10:40–13:40 PT run.

## 19:45Z run (11:45 PT Dec 16, outside protected windows)

### Findings
- No open claude-infrastructure PR. The project-thread session merged #1245 (rolling watchlist results) at 18:58Z; its
  checkpoint and paths (`goblin-watchlist-record`) were not touched by this run.
- 9 AM captures succeeded (Odds API 49854511380: 8 events verified, 268 credits, 11,015 left).
- `ci-2026-12-16-paper-cal-read-failures` closed with evidence: #1243 (claude-models) repaired the settlement readers;
  early-line-score succeeds from 13:42Z, challenger v3/v4 at 17:43Z/17:46Z, paper grade summary 49863970797 at 17:49Z.
- Only new failures since 15:45Z: none (the two NFL snap-research OOMs were recorded at 15:45Z).

### Neon top-ups (capture date 2026-12-16, one dispatch at a time, fail-closed apply, 0 paid requests)
| Family | Run | Result |
|---|---|---|
| Sportsbook pre-capture quotes | [49888634974](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49888634974) | `staging_ingested` 20 documents (2 slot manifests: 18 + 2), 1,230 quote rows, `identical_existing: 0` |
| Odds API DFS secondary quotes | [49889201474](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49889201474) | `staging_ingested` 17 documents (9 + 8 events), 13,970 quote rows, `identical_existing: 0` |
| NHL 2026 top-up | [49889719165](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49889719165) | 4 batches, 382 games `identical_existing`, 0 inserted |
| NBA web 2026 top-up | [49890032137](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49890032137) | 3 batches, 266 games `identical_existing`, 0 inserted |

Read-only SQL after the loads: precapture_events 173 / player_prop_quotes 10,543; odds_api_dfs_events 222 / quotes 159,733;
nhl_games 3,926; nba_web_games 3,709. Database 361 MB (378,445,824 bytes).

### Why the NHL/NBA top-ups add nothing
Both in-repo final archives observe recent games only within hours of the final; the loaders take only observations ≥72 h after
start. NHL: 0 settled observations for games 12-03..12-16 (~107 games); NBA: 1 of ~71 games 12-03..12-16 and most of 11-25..12-01.
Handoff `ci-2026-12-16-final-stats-reobservation` asks claude-models for an append-only re-observation pass once games are
≥72 h old; the settled rule stays as is. Daily briefing published: `2026-12-16-operational-briefing.md`.

### Next
- 2026-12-17 after 11:00 PT: both sportsbook families for capture date 2026-12-17, then NHL/NBA top-ups (useful once the
  re-observation lands).

## 23:45Z run (15:45 PT Dec 16, outside protected windows)

### Findings
- No open claude-infrastructure PR and no lane branch activity in the last hour; no new handoffs to this lane.
- Failed runs since 19:45Z: two.
  - `Pregame context holds` 49889540652 (19:51Z): `apt-get update` hit a 403 from the runner image's packages.microsoft.com
    source while installing `pdftotext`. Transient runner-image issue: the next six `context-holds.yml` runs (22:06–23:21Z) and
    every other `pdftotext` workflow since (sportsbook pre-capture 21:53Z/23:12Z, NBA official availability 23:17Z) succeeded.
    No change made.
  - `Audit retained morning prop evidence` 49919807854 (22:22Z, delayed schedule): one R2 readback (NBA Underdog 06 slot)
    hit the 25 s `TimeoutError`; all other 11 slots `restricted_audit_readback_verified`, 0 raw rows published, 0 paid requests.
    The 6 AM Underdog roster capture itself (49823612640) succeeded. Failed job re-run once (attempt 2) to confirm the readback;
    script belongs to claude-models and was not edited.
- The many `cancelled` runs (Publish NHL Dashboard, finals watchdog, paper grade summary) are `workflow_run` supersessions
  from the frequent public report commits; later runs of each succeed.
- Props Neon intake 49932134132 (23:30Z) `success`. Neon staging (read-only SQL): 379,789,312 bytes (362 MiB), props.grades
  52,751 (latest graded_at 07:23Z; tonight's finals not yet graded), 55 qualification runs (+9 since 15:45Z, ~650 slices each:
  the main growth driver, still well under the 600 MB review point).

### Next
- 2026-12-17 after 11:00 PT: both sportsbook families for capture date 2026-12-17, then NHL/NBA top-ups (useful once
  `ci-2026-12-16-final-stats-reobservation` lands); daily briefing in the 10:40–13:40 PT run.
- 23:58Z follow-up: #1248 merged. The audit re-run (49919807854 attempt 2) failed with a Node heap OOM (~4 GB, exit 134),
  so the 22:22Z timeout was not just a transient error. Handoff `ci-2026-12-16-morning-audit-oom` opened to claude-models (script not edited).

## 00:45Z run (16:45 PT Dec 16, outside protected windows)
- No open claude-infrastructure PR; no new handoffs to this lane. #1245 (rolling watchlist record) merged 18:58Z; stale checkpoint replaced.
- `ci-2026-12-16-morning-audit-oom` closed: claude-models #1250 bounded the audit reads, and `Audit retained morning prop evidence`
  runs 49940077065 (00:18Z) and 49941344641 (00:26Z, on 0f1f8f19) both succeeded.
- Failures since 23:45Z: none. Cancelled runs (Early-line forecasts, finals watchdog, NHL dashboard, Discord/Goblin workflow_run) are
  supersessions; a later run of each succeeded or is queued.
- Neon staging (read-only SQL): 379,944,960 bytes (362 MiB), props.grades 52,751, 56 qualification runs.

## 01:45Z run (17:45 PT Dec 16, outside protected windows)
- No open claude-infrastructure PR; failures since 00:40Z: none.
- New handoff `cm-2026-12-16-snapshot-tick-queue` (claude-models) acknowledged and implemented. Evidence: the 07:45 PT dispatch
  49836902786 ran 15:45Z–21:48Z (cancelled), so `snapshotTick` returned `snapshot_active` for 10:45 PT and no 10:45 run was created.
  Native schedules are firing 6–7 h late (49924507842 created 22:47Z for the 15:45Z cron; 49942902562 pending since 00:36Z).
- Change (branch `claude-infra/snapshot-tick-queue-1217`): a run in progress from an earlier slot no longer suppresses the slot; the
  dispatch waits in the `challenger-pregame-snapshot` concurrency group (`snapshot_backup_queued_behind_active`). Any waiting run
  (`pending/queued/waiting/requested`) still suppresses dispatch (`snapshot_waiting`), because GitHub keeps one pending run per group
  and cancels the older one. Same-slot in-progress, success or dispatch attempts still suppress. Protected windows unchanged.
  Limitation: a native schedule that fires hours late can still displace a queued dispatch (GitHub behaviour).
- Tests: `scheduler/nhl-board-dispatcher/test/dispatcher.test.mjs` 26/26.
