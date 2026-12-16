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
