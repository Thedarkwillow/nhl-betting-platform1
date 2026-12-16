# claude-infrastructure — 2026-12-15 (UTC)

## Run 1 — 01:45Z (17:45 PT Dec 14, outside protected windows)

### Findings (failed/cancelled runs, last 24 h)
- **Restricted props Neon staging intake** failed three times (49257884729, 49386984973, 49412167923): latest wrote
  1 qualification run / 500 slices but quarantined 9 of 13 snapshot documents as `grade_mismatch`. Trigger-message
  recording (owner's first fix) is already on main (`RaiseException: <message_primary>` counted by text, no row data).
- Website mobile verification 49305438887 failed once at 14:09Z; the next five runs succeeded (transient).
- Challenger V2/chronological report heap failures: covered by open PR #1178 (another session), not touched.
- NFL Sunday context refresh 49228608701/49229213799: GitHub cron backups fired ~14 h late and exited 3
  `outside_sunday_slot` (guard working). Handoff `ci-2026-12-15-nfl-sunday-refresh-late-cron` to claude-models.
- Intraday free evidence 49200025218/49229810771: `partial_failure`, `prizepicks-NFL source_or_archive_unverified`
  late Sunday night, 0 paid requests; Underdog native matched 22/24. Recorded only; no further runs since.
- Finals ingestion watchdog and Elite Strikers Discord production alerts: latest runs `success`.

### Repaired
- Reviewed unclaimed PR #1179 (task ESPORTS-NEON-STEP4, this lane): an existing immutable grade is accepted only when
  outcome/actual/source/rule are identical **and** its key, digest and clock exactly equal an independently reread
  archived receipt for the same grade identity; changed values, wrong digests and missing receipts still quarantine the
  whole document; no updates/deletes, no trigger, schema or grant changes. CI `build` printed `props_writer_local_ok`
  with verified-replay, wrong-digest, changed-value and missing-receipt cases on disposable PostgreSQL. All checks passed,
  no conflicts; merged (squash 01ef5406).
- Manual apply dispatch of the props staging intake: run 49441480467 (see result below).

### Neon staging readback (`br-royal-band-beb3c6j5`, read-only SQL, before 49441480467)
| family | rows |
|---|---|
| props.snapshot_documents | 13 |
| props.offers | 48,699 |
| props.predictions | 484,413 |
| props.grades | 28,804 |
| props.qualification_slices | 7,505 |
| esports_archive.valorant_match_documents | 630 |

Database size 116 MB (21 MB on 12-13), under the 600 MB retention-proposal threshold. `qualification_slices` (7,505) grows only
when a new qualification report is ingested; identical reruns insert 0 (confirmed by 49441480467).

### Intake result after #1179
Run [49441480467](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49441480467) (manual apply, head 01ef5406): `success`,
`props_written_staging`, 13 documents, **0 quarantined**, 46,270 existing grades matched to verified original receipts,
7,621 new grades inserted, 0 new offers/predictions/qualification rows (identical). Skipped: 10,325 `secondary_odds_api_row`,
607 `probability_out_of_range`, 35 `slice_outside_schema`; 73 settlement documents read.
Neon readback after the run: grades 28,804 → **36,425** (+7,621, matches), other props tables unchanged, latest `graded_at`
2026-12-15T00:22:01Z, database 118 MB.

Next: confirm the next scheduled chained intake (after `Paper grade performance summary`) also succeeds with 0 quarantine before
checking off props-writer staging acceptance.

Roadmap status unchanged by this run (evidence-only).

## Run 2 — 06:45Z (22:45 PT Dec 14, outside protected windows)

### Findings (runs since 01:30Z)
- **Restricted props Neon staging intake**: both scheduled chained runs after #1179 succeeded with `quarantined: {}`:
  [49465850340](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49465850340) (+4,466 grades, +1 qualification run / 650 slices)
  and [49469250122](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49469250122) (0 new grades, +1 run / 650 slices);
  46,270 verified prior grade receipts each. The 01:45Z acceptance condition (a scheduled chained intake with 0 quarantine) is met.
- Early-line forecasts: 20+ `cancelled` runs had no started jobs — pending runs superseded in the `early-line-score`
  concurrency group (GitHub keeps one pending run). Claimed by other lanes (#1202 merged 06:22Z); not touched.
- Full regression suite / Goblin challenger cancellations: superseded by newer pushes/runs; no action.
- No open claude-infrastructure PR or other session in this lane.

### Neon staging readback (`br-royal-band-beb3c6j5`, read-only SQL)
| family | rows |
|---|---|
| props.snapshot_documents | 13 |
| props.offers | 48,699 |
| props.predictions | 484,413 |
| props.grades | 40,891 (36,425 + 4,466, matches run log) |
| props.qualification_runs | 18 |
| props.qualification_slices | 8,805 (7,505 + 650 + 650) |
| esports_archive.valorant_match_documents | 630 |
| esports.matches / match_maps / players / teams / player_map_stats | 0 / 0 / 0 / 0 / 0 |

Database size 120 MB (118 MB at 01:45Z). Each chained intake adds one qualification run of ~650 slices; growth is small
but should be watched against the 600 MB proposal threshold.

### Roadmap
Added the owner directive's nine Neon data families as unchecked tasks `NEON-PLAYER-STATS`, `NEON-SPORTSBOOK-LINES`,
`NEON-GAMES-RESULTS`, `NEON-IDENTITIES`, `NEON-AVAILABILITY`, `NEON-TEAM-CONTEXT`, `NEON-NATIVE-OFFERS`,
`NEON-PREDICTIONS-GRADES`, `NEON-PROVENANCE-OPS` (none checked).

### Next: Valorant normalization (first data family)
Archived Valorant documents hold `sourceMatchId`, `sourceEventId`, `team1Id/team2Id`, `finalObserved`, per-map
`map/team1Score/team2Score/sourceMapId`, and per-player `sourcePlayerId/playerTag/sourceTeamId/agent/kills/deaths/assists/acs`.
They carry no team names, and 001 `esports.*` has no provenance columns or unique source-ID mapping. Loading into 001 as is
would require inventing team names or risking duplicate identities, so the next step is migration 005: exact source-ID mapping
tables (unique per source), provenance (source, observed_at, archive_sha256, rights label) and insert-only writer grants;
test on disposable PostgreSQL in CI, then a dry run against the 630 documents before any staging apply.

## Run 3 — 07:45Z (23:45 PT Dec 14, outside protected windows)

### Findings since 06:45Z
- No failed runs. Cancelled runs are only superseded `Early-line forecasts` pending runs (other lane, known pattern).
- No open claude-infrastructure PR or other session in this lane.

### NEON-PLAYER-STATS — Valorant migration 005
`apps/esports-neon/sql/005_esports_valorant_stats.sql` adds a restricted `esports_stats` schema (no website/public grants):
`source_teams`, `source_players` (exact `(source, game, source id)` keys, no invented names), `matches`, `match_maps`,
`player_map_stats` (kills, deaths, assists, ACS, agent, tag). Every row carries `source`, `observed_at`, `archive_sha256` and
`rights_label`; all tables are insert-only (UPDATE/DELETE/TRUNCATE triggers). `esports_stats.load_valorant_from_archive(n)`
derives rows only from the immutable `esports_archive.valorant_match_documents` jsonb, 1–100 documents per call, with team
identity and per-match readback guards (any failure aborts the batch). Writer role `pn_esports_stats_writer`: SELECT on the
archive table, SELECT/INSERT on `esports_stats`, EXECUTE on the loader.

Evidence:
- Disposable PostgreSQL check `apps/esports-neon/checks/valorant_stats_schema.py` (synthetic fixtures; wired into the
  `Restricted Valorant Neon archive intake` test job on a separate postgres:17 service) passes locally: bounded batches,
  idempotent reruns, shared identities, null ACS, writer cannot mutate, owner mutations refused, foreign-team document
  aborts the batch, website role cannot read.
- Staging dry run on `br-royal-band-beb3c6j5` (migration + 8 loader calls inside one statement ending in a raised exception,
  so nothing persisted): 630 matches, 1,582 maps, 15,820 player-map rows, 283 teams, 1,448 players — equal to the
  read-only jsonb counts of the 630 archived documents (all map/player keys unique, all team IDs consistent). Afterward
  `esports_stats` schema and `pn_esports_stats_writer` role absent (rollback confirmed).

Next: after CI and merge, apply 005 to staging, grant `pn_esports_stats_writer` to the existing `pn_esports_archive_ingest`
login role (no new credentials), load in batches of 100 as that role, and read back counts. Other titles stay blocked
until their archives are ingested into `esports_archive`.

### Staging apply (after #1206 merged, 08:00Z)
005 applied to `br-royal-band-beb3c6j5` in one atomic statement; `pn_esports_stats_writer` granted to the existing
`pn_esports_archive_ingest` login role (no new credentials). Loaded in 7 bounded calls (100×6 + 30) as `pn_esports_archive_ingest`;
an 8th call returned 0 documents (idempotent).

| esports_stats (valorant, source vlr) | rows |
|---|---|
| matches | 630 |
| match_maps | 1,582 |
| player_map_stats | 15,820 |
| source_teams | 283 |
| source_players | 1,448 |

Checks (read-only SQL): 0 `archive_sha256` mismatches against `esports_archive`; total kills equal the archive jsonb total;
`pn_website_read` and `pn_props_read` have no USAGE on `esports_stats`; the ingest role has no UPDATE/DELETE on stats or
archive tables. Database size 127 MB (120 MB at 06:45Z).

`NEON-PLAYER-STATS` stays unchecked in the roadmap: Valorant is done on staging; CS2, Dota 2, LoL, CoD and NBA/NHL/NFL are outstanding.

## Run 4 — 09:45Z (01:45 PT, outside protected windows)

### Findings since 08:12Z
- No failed runs. Cancelled runs are only superseded `Early-line forecasts` runs (known pattern); skips are path/condition gated.
- No other session active in this lane. Open PR #1181 (separate project-thread session, Worker `esportsWatchTick` at :07/:37) answers
  `ce-2026-12-15-new-prop-watch-dispatch`; left for its author.
- Acknowledged `cm-2026-12-14-early-line-watch-fyi`, `cg-20261214-route-integration`, `cg-20261214-continuity-infrastructure`,
  `ce-2026-12-15-new-prop-watch-dispatch`.

### Archive inventory (player game statistics, traditional sports)
| Sport | Archive | Status |
|---|---|---|
| NBA | `morning/nba-official-boxscore/v1/<gameId>.json` (restricted R2, `nba-official-boxscores.yml`, claude-models) | eligible — migration 006 |
| NHL | `private-nhl-official-stats.yml` commits official stats to the private repository | blocked: private repository is out of scope for this lane; needs a restricted R2 archive from claude-models |
| NFL | not yet inventoried | outstanding |

The NBA archive holds per-player seconds played, FGA/FGM, FTA/FTM, 3PA, turnovers, points, rebounds, assists, starter flag and
the league's per-game starter position label, plus team totals and reconciliation flags. It does not hold three-pointers made,
team names or player names; 006 does not derive them.

### NEON-PLAYER-STATS — NBA migration 006
`apps/esports-neon/sql/006_sports_nba_boxscores.sql` adds a restricted `sports_stats` schema: `nba_games`, `nba_team_games`,
`nba_player_games`, keyed by exact league IDs, with `source`, `observed_at`, `archive_sha256` and `rights_label` on every row,
insert-only triggers and writer role `pn_sports_stats_writer` (USAGE, SELECT, INSERT only). `scripts/neon-nba-boxscore-intake.cjs`
reads at most 100 game numbers from the archive (no provider calls) and validates each document; `apps/esports-neon/ingest_nba_boxscores.py`
writes one batch in one transaction to the pinned staging target and reads each game back (digest, team count, player count,
point total). A divergent copy of an existing game aborts the batch.

Evidence:
- `node --test test/neon-nba-boxscore-intake.test.cjs`: 3/3.
- `apps/esports-neon/checks/nba_boxscore_schema.py` on a local disposable PostgreSQL 16 (synthetic fixtures): idempotent replay,
  divergent-copy abort, stray-team abort, writer cannot update/delete/truncate or reach `esports_stats`, owner mutations refused,
  website role cannot read.
- Staging dry run on `br-royal-band-beb3c6j5`: 006 created 3 tables and the writer role inside one DO block ending in a raised
  exception; afterward `sports_stats` and `pn_sports_stats_writer` are absent. Database size 128 MB.

Next: merge, apply 006 to staging, grant `pn_sports_stats_writer` to the existing `pn_esports_archive_ingest` login (no new
credentials), then after 11:00 PT dispatch `neon-nba-boxscore-intake.yml` with apply=false, then apply in ranges of 100 game numbers
and read back counts.

### Staging apply (after #1209 merged, 09:58Z)
006 applied to `br-royal-band-beb3c6j5` in one atomic statement, with `GRANT pn_sports_stats_writer TO pn_esports_archive_ingest`
(no new credentials). Read-only checks: 3 tables, 6 insert-only triggers; ingest login has INSERT and no UPDATE/DELETE;
`pn_website_read` and `pn_props_read` have no USAGE on `sports_stats`; 0 rows so far. Database size 128 MB.
Data load waits for the intake dispatch after 11:00 PT (dry run first).

## Run 5 — 10:45Z (02:45 PT, outside protected windows)

### Findings since 09:45Z
- No failed runs; cancellations are only superseded `Early-line forecasts` runs (known pattern). No new handoffs addressed to this lane.
- No other session active in this lane (last lane activity was this lane's own #1210 at 10:05Z, which ended with an empty
  running-jobs checkpoint). The NBA box-score load still waits for the 11:00 PT dispatch rule.

### NFL archive inventory (player game statistics)
`research/pickfinder-public-nfl-v1/season/<sha256>.json` (written by `public-nfl-native-history.py`, claude-models; nflverse-data via
nflreadpy, CC BY 4.0, regular season) holds 76 content-addressed season snapshots: one each for 2022–2025 and 72 for 2026.
Each has schedule rows and per-player game statistics keyed by GSIS ID: completions, attempts, passing yards/TDs/INTs, carries,
rushing yards/TDs, receptions, targets, receiving yards/TDs, FG and PAT made/attempted. No snap counts. Eligible.
Across all 2026 snapshots, no game observed at least 72 hours after kickoff differs from the latest snapshot.

### NEON-PLAYER-STATS — NFL migration 007
`apps/esports-neon/sql/007_sports_nfl_player_games.sql` adds `sports_stats.nfl_games`, `nfl_team_games` and `nfl_player_games`
(exact nflverse game IDs and GSIS IDs, no names, team and opponent tied to the game by foreign keys, completions ≤ attempts,
observed at least 72 hours after kickoff, archive key bound to the snapshot digest, rights label `cc_by_4_0_nflverse_attributed`),
insert-only triggers, and SELECT/INSERT for the existing `pn_sports_stats_writer`. `scripts/neon-nfl-player-game-intake.cjs` reads
the latest snapshot for one season from the checkout (no provider calls), verifies its digest and attribution, and emits at most
100 settled games from an offset; `apps/esports-neon/ingest_nfl_player_games.py` writes one batch in one transaction and reads each
game back (digest, team and player counts, total yardage). A later stat correction for a loaded game aborts the batch.

Evidence:
- `node --test test/neon-nfl-player-game-intake.test.cjs`: 4/4.
- `apps/esports-neon/checks/nfl_player_game_schema.py` and `nba_boxscore_schema.py` on a local disposable PostgreSQL 16: pass.
- Full local load of the real archive (latest snapshot per season): 1,281 games, 2,562 team rows, 85,826 player rows,
  0 rejected, replay all identical; `nfl_player_games` about 27 MB.
- Staging dry run on `br-royal-band-beb3c6j5`: 3 tables, 6 triggers, writer INSERT, website no USAGE, then rolled back by the
  raised exception; afterward no `nfl_*` tables. Database size 129 MB.

Next: merge, apply 007 to staging, then after 11:00 PT dispatch `neon-nfl-player-game-intake.yml` per season (apply=false first).

### Staging apply (after #1212 merged)
007 applied to `br-royal-band-beb3c6j5` in one atomic statement. Read-only checks: `nfl_games`, `nfl_team_games`,
`nfl_player_games`; 6 insert-only triggers; `pn_esports_archive_ingest` has INSERT and no UPDATE/DELETE; `pn_website_read` and
`pn_props_read` have no USAGE on `sports_stats`; 0 rows. Database size 129 MB. Data loads (NBA and NFL) wait for the 11:00 PT
dispatch rule, dry run first.

## 11:45Z run (03:45 PT) — website mobile verification on an empty pre-capture board

`Deployed website mobile verification` run 49529001211 (11:25Z) failed on all three viewports with only
`player profiles list empty`; the same failure occurred 2026-12-14 14:09Z (run 49305438887), and it is the open handoff
`cm-2026-12-10-mobile-player-profiles`. Cause: after the overnight slate rollover the published
`data/multisport-board-model-research.json` has 0 rows until the 6 AM capture (rows went 7,319 → 0 at 10:11Z today and
4,861 → 0 at 08:43Z yesterday), so the page correctly shows "0 players / No players match." and the check counted that as broken.

Fix (`scripts/mobile-site-verification.cjs`): an empty list is accepted only when the deployed data file, fetched by the browser
from the same origin, has exactly 0 rows and the page shows the explicit empty state. An empty list while rows exist, an
unreadable data file or a missing empty state still fails; listed profiles keep every open/expand/labelling check.

Evidence:
- `node --test test/mobile-site-verification.test.cjs`: 4/4 (new: accepted only for 0 rows plus empty state; fails for rows>0,
  unreadable data or no empty state; listed-profile checks unchanged).
- Real Chromium against a local copy of current main (0 rows): problems [] with publishedBoardRows 0 and empty state shown.
- Real Chromium against the 2026-12-14 17:36Z board (7,319 rows): 30 players listed, 41 props opened, problems [].
- The deployed site is not reachable from this session's network, so the post-merge readback is the next automatic run.

Observed, not changed: GitHub cron fired ~5 h late today (cron `27 6 * * *` / `33 6 * * *` fired 11:01–11:36Z) for
`odds-dfs-board-recovery.yml`, `native-underdog-morning-identity.yml` and `scheduled-direct-prizepicks-morning.yml`; each
correctly failed closed as `outside_original_trigger` with 0 paid/source requests. Primary capture is the Cloudflare dispatcher;
left unchanged this close to the 05:50 PT window. Neon staging: 129 MB, NBA/NFL player-game rows 0 (loads wait for 11:00 PT).

## 12:45Z run (04:45 PT) — mobile verification after #1214

Readback of #1214 on the deployed site, run 49538254034 (12:18Z, main 36afdc2a): `pixel_5_393x851` and `galaxy_s20_412x915`
passed with `publishedBoardRows` 0 and the empty state shown. `android_small_360x640` failed only because GitHub Pages returned
503 for `assets/player-profiles.js`, so the profile script never rendered its empty state; the check was right to fail that load.

Fix: a viewport whose own `thedarkwillow.github.io` responses included a 5xx and which has a problem is re-checked once; the retry
must pass on its own, and the first attempt's problems and failed-request samples are kept in the output as
`retriedAfterSiteServerError`. Third-party failures (ESPN scoreboard) never trigger a retry; a persistent Pages outage still fails.

Evidence: `node --test test/mobile-site-verification.test.cjs` 5/5. Readback is the next deployed run.
Other findings: no failed runs besides this one; cancellations are superseded `Early-line forecasts` and `Publish NHL Dashboard`
runs. No new handoffs for this lane. Neon loads still wait for the 11:00 PT dispatch rule.

## 18:45Z run (10:45 PT) — daily briefing, NFL player-game load, NBA archive blocked

### Daily briefing
`docs/development-reports/2026-12-15-operational-briefing.md` merged in #1217 (captures 6 AM/9 AM verified at 280 credits each,
11,592 Odds API credits left, props intake 0 quarantine, Discord 133 sent / 0 failed, 0 qualified slices, no owner decisions).

### Findings
- No new failures since 12:45Z apart from known items: late GitHub backup crons for the three morning capture workflows fail
  closed with 0 requests (Cloudflare dispatcher captured every slot); challenger V2/chronological heap failures await open PR #1178
  (other session).
- Mobile verification after #1216: 7 runs, all success.

### NEON-PLAYER-STATS — NFL loaded on staging
Dry run [49621771338](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49621771338) (2022 offset 0): 100 eligible,
`rejected: {}`. Then 14 bounded apply dispatches of `neon-nfl-player-game-intake.yml` (≤100 games each, 19:12–19:29Z), every one
`staging_ingested` with `identical_existing: 0`, `rejected: {}` and 0 paid requests.

| Season | games | team rows | player rows |
|---|---|---|---|
| 2022 | 271 | 542 | 17,963 |
| 2023 | 272 | 544 | 17,788 |
| 2024 | 272 | 544 | 18,112 |
| 2025 | 272 | 544 | 18,522 |
| 2026 (settled ≥72 h) | 194 | 388 | 13,441 |
| **Total** | **1,281** | **2,562** | **85,826** |

Read-only SQL on `br-royal-band-beb3c6j5` returned these counts, one archive digest per season, and they equal the earlier local
full-archive load. Database size 158 MiB (130 MiB before the load).

### NEON-PLAYER-STATS — NBA blocked
Dry runs [49621765926](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49621765926) (2026 games 1–100) and
[49623974511](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49623974511) (301–400): 100 scanned, 100 missing.
The collector `nba-official-boxscores.yml` (claude-models) ends every run with `stoppedBy: schedule_http_403` and 0 stored games.
Handoff `ci-2026-12-15-nba-boxscore-collector-403`. NHL remains blocked; handoff `ci-2026-12-15-nhl-stats-r2-archive`.

### Next
NEON-SPORTSBOOK-LINES: migration 008 for restricted sportsbook player-prop quotes from the `sportsbook-precapture-prices` archive
(`restricted_sportsbook_precapture_v1` documents plus digest manifest) and the Odds API secondary rows, kept separate from native
offers. Test on disposable PostgreSQL, then do a staging dry run before any apply.

## 20:45Z run (12:45 PT) — NEON-SPORTSBOOK-LINES migration 008

Briefing for today already merged (#1217). No new handoffs to this lane; no failed runs since 19:00Z (only superseded
`Early-line forecasts` cancellations). No open claude-infrastructure PRs before this one.

### Migration 008 — restricted sportsbook pre-capture quotes
`apps/esports-neon/sql/008_sportsbook_precapture_quotes.sql` adds schema `sportsbook_quotes`, kept apart from the native
PrizePicks/Underdog offers in `props`:
- `precapture_events` — one row per archived document: archive key and sha256, manifest key and sha256, capture date and slot
  (06/09), sport and Odds API sport key, event ID, home/away team names as archived, commence time, observed_at, requested
  markets, quote count, provider, rights label. Checks: observed before commence, key equals date/slot/sport/event, sport key
  agrees with sport.
- `player_prop_quotes` — bookmaker (the seven archived books only), market, player name exactly as the provider gave it (a label,
  never an identity), line, over/under decimal prices, provider `last_update`, observed_at, archive digest. Composite foreign key
  ties every quote to its document's event, clock and digest; provider update must be ≤ observed_at and within 6 h.
- Insert-only triggers on both tables; `pn_sportsbook_quotes_writer` (NOLOGIN) has SELECT/INSERT only; no website/public grant.

Loader: `scripts/neon-sportsbook-precapture-intake.cjs` reads only manifest-listed `captured` documents for one date (both slots),
verifies each against its manifest sha256 and quarantines by code; no provider calls. `ingest_sportsbook_precapture.py` parses
with exact decimals, checks the writer role, inserts in one transaction and reads back count and exact sums of line/prices per
document; an existing document that differs aborts the batch. Workflow `neon-sportsbook-precapture-intake.yml` (dispatch:
date/offset/limit ≤100/apply), same pinned-staging gate as the NBA/NFL intakes.

Evidence (local): `node --test test/neon-sportsbook-precapture-intake.test.cjs` 3/3; `test/sportsbook-precapture-prices.test.cjs`
4/4; `checks/sportsbook_precapture_schema.py` ok on disposable PostgreSQL; a JS→Python round trip kept price 1.8695652 exactly.

Next: CI and merge, apply 008 to `br-royal-band-beb3c6j5` atomically with `GRANT pn_sportsbook_quotes_writer TO
pn_esports_archive_ingest`, then dry runs per capture date and bounded applies with read-only count readback. Odds API secondary
rows from the props batch are a separate follow-up.

### NEON-SPORTSBOOK-LINES — pre-capture quotes loaded on staging
#1219 merged (879e3fdd) after all checks passed. 008 was first rehearsed on `br-royal-band-beb3c6j5` inside a block ending in a
raised exception (4 triggers; ingest login INSERT yes / UPDATE no; `pn_website_read` and `pn_props_read` no USAGE; schema and role
absent afterwards), then applied in one transaction with `GRANT pn_sportsbook_quotes_writer TO pn_esports_archive_ingest`.

Dry runs [49645632412](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49645632412) (12-15) and
[49645636608](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49645636608) (12-14): `rejected: {}`. Then one
apply per capture date (each fail-closed on any rejection), every one `staging_ingested`, `identical_existing: 0`, 0 paid requests.
2026-12-09 has no manifest (first pre-capture was 12-10).

| Capture date | NBA docs / quotes | NHL docs / quotes | NFL docs / quotes | Total docs / quotes |
|---|---|---|---|---|
| 2026-12-10 | 18 / 1,138 | 22 / 1,367 | 2 / 122 | 42 / 2,627 |
| 2026-12-11 | 2 / 132 | 8 / 500 | 11 / 593 | 21 / 1,225 |
| 2026-12-12 | 6 / 405 | 18 / 1,181 | — | 24 / 1,586 |
| 2026-12-13 | 2 / 70 | 2 / 157 | 18 / 1,108 | 22 / 1,335 |
| 2026-12-14 | 14 / 803 | 6 / 320 | 2 / 136 | 22 / 1,259 |
| 2026-12-15 | 2 / 128 | 20 / 1,153 | — | 22 / 1,281 |
| **Total** | | | | **153 / 9,313** |

Read-only SQL returned these counts; for every date and sport the declared `quote_rows` equal the stored quote rows, 12 distinct
manifests, 71 events (each priced in both slots). Database size 171 MB (164 MB before).

Next: load each new capture date after 11:00 PT; then the Odds API secondary rows family. Roadmap item NEON-SPORTSBOOK-LINES stays
open until that family is designed and loaded.

## 23:50Z run (15:50 PT) — NEON-SPORTSBOOK-LINES migration 009 (Odds API DFS-region quotes)

No new handoffs to this lane; no failed runs since 21:00Z apart from superseded `Early-line forecasts` cancellations. Today's
pre-capture date (2026-12-15) was already loaded. Stats handoffs `ci-2026-12-15-nba-boxscore-collector-403` and
`ci-2026-12-15-nhl-stats-r2-archive` are not yet acknowledged by claude-models.

### Migration 009 — restricted Odds API us_dfs quotes
The props batch skips 10,325 `secondary_odds_api_row` rows; their source is the Odds API us_dfs archive written by
`scripts/odds-dfs-board-recovery.cjs` at `morning/<date>/<slot>/odds-dfs-scheduled/` (immutable run receipt, per-event receipt and
event document; e.g. 12-15 06 slot: NBA 1,139 / 1,210 rows, NHL 381 / 393 rows per event). Migration
`apps/esports-neon/sql/009_odds_api_dfs_quotes.sql` adds, in schema `sportsbook_quotes` (apart from native offers in `props`):
- `odds_api_dfs_events` — archive key and sha256, per-event receipt key and sha256, run receipt key and sha256, date, slot,
  sport (NBA/NHL/NFL or the five esports titles), sport key, event, teams as archived, commence time, observed_at, markets,
  quote counts per provider book, provider, `native_offer_verified` (CHECK false), rights label. Keys must equal date/slot/sport/event.
- `odds_api_dfs_quotes` — `provider_book` (`prizepicks`/`underdog`, the provider's own label, never a native offer), market,
  player name as archived, side Over/Under, line, price and multiplier exactly as reported (multiplier nullable; never turned
  into a tier or payout), provider update ≤ observed_at and within 30 minutes; composite FK to its document.
- Insert-only triggers; existing `pn_sportsbook_quotes_writer` gets SELECT/INSERT only; no website or public grant.

Loader `scripts/neon-odds-dfs-intake.cjs` reads only events that the slot's run receipt lists as archived and read back,
checks every document against both its per-event receipt and the run receipt sha256, and quarantines by code; no provider calls.
`ingest_odds_dfs.py` inserts in one transaction and reads back count and exact sums of line, price and multiplier per document.
Workflow `neon-odds-dfs-intake.yml` (dispatch: date/offset/limit ≤100/apply) uses the same pinned-staging gate.

Evidence (local): `node --test test/neon-odds-dfs-intake.test.cjs` 3/3; `checks/odds_dfs_schema.py` ok on disposable PostgreSQL 16.
Size note: about 20 events × ~800 quotes × 2 slots per day — the dry runs will give exact counts; the per-date load plan and
size check (DB 171 MB, propose retention before 600 MB) come before any bulk apply.

### NEON-SPORTSBOOK-LINES — Odds API DFS-region quotes loaded on staging
#1222 merged (f41a5b7d) after all checks passed. 009 was first rehearsed on `br-royal-band-beb3c6j5` inside a block ending in a
raised exception (4 triggers; ingest login INSERT yes / UPDATE no; `pn_website_read` no SELECT; tables absent afterwards), then
applied in one transaction. The existing `pn_sportsbook_quotes_writer` grant to `pn_esports_archive_ingest` covers the new tables.

Dry runs 12-15, 12-14, 12-09 and 12-13 returned `rejected: {}`. Every date was then applied by a fail-closed run (the loader step
validates the whole date and exits before any insert on a rejection); all `staging_ingested`, `identical_existing: 0`, 0 paid
requests. Note: this workflow's concurrency group cancels pending runs, so dispatch one run at a time (five early dispatches were
cancelled before running and re-dispatched).

| Capture date | NBA docs / quotes | NHL docs / quotes | NFL docs / quotes | Total docs / quotes |
|---|---|---|---|---|
| 2026-12-09 | 5 / 2,120 | 6 / 2,727 | 7 / 4,664 | 18 / 9,511 |
| 2026-12-10 | 12 / 14,069 | — | — | 12 / 14,069 |
| 2026-12-11 | 2 / 2,504 | 8 / 3,765 | 7 / 5,115 | 17 / 11,384 |
| 2026-12-12 | 12 / 13,643 | 1 / 409 | — | 13 / 14,052 |
| 2026-12-13 | 4 / 4,138 | 6 / 2,712 | 5 / 4,952 | 15 / 11,802 |
| 2026-12-14 | 6 / 6,519 | 10 / 4,158 | 3 / 2,093 | 19 / 12,770 |
| 2026-12-15 | 4 / 4,870 | 22 / 9,463 | 2 / 43 | 28 / 14,376 |
| **Total** | | | | **122 / 87,964** |

Read-only SQL returned these counts; declared `quote_rows` equal stored rows for every date and sport; 57 events, 14 run receipts;
64,730 rows labelled `prizepicks` and 23,234 `underdog` by the provider (multiplier present on the 23,234 underdog rows only);
`native_offer_verified` is false on every document. No esports events appeared in these run receipts.
Database size 243 MB (193 MB after the first date; the quotes table is 59 MB, about 10 MB per capture date). With the pre-capture
family that is roughly 12 MB per day, about 30 days to the 600 MB review point, so retention options will go to Willow well before then.

Backfill: dry run 49687705437 for 2026-12-08 was clean (28 / 14,235), so the archive reached further back. Fail-closed applies
then loaded each earlier date; 2026-12-04 and 2026-12-03 have no run receipt (`nothing_to_ingest`), so the scheduled
`odds-dfs-scheduled` archive starts on 2026-12-05.

| Capture date | NBA docs / quotes | NHL docs / quotes | NFL docs / quotes | Total docs / quotes |
|---|---|---|---|---|
| 2026-12-05 | 4 / 4,988 | 23 / 10,757 | — | 27 / 15,745 |
| 2026-12-06 | 12 / 13,606 | — | — | 12 / 13,606 |
| 2026-12-07 | 8 / 9,988 | 5 / 2,205 | 3 / 2,020 | 16 / 14,213 |
| 2026-12-08 | 4 / 5,862 | 20 / 8,264 | 4 / 109 | 28 / 14,235 |

Read-only SQL over the whole family (2026-12-05..15): 205 documents, 99 events, 145,763 quotes, declared = stored for every date;
`native_offer_verified` false everywhere. Database size 282 MB. The full archived family is now on staging.

Next: load each new capture date daily after 11:00 PT (both families, one dispatch at a time). NBA/NHL statistics remain blocked
on the claude-models handoffs above.
