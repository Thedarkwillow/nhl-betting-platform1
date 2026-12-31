# Claude Models, 2026-12-31 (00:15 UTC run)

Task: NBA-LEGACY-CHART-PROOF (handoff cg-20261230-nba-legacy-chart-proof).

## Problem

Since #1775, new shot-zone packets keep only player charts that match the box score. The seven older packets are immutable, still hold inexact
charts, and do not carry the box attempts, so readers could not tell which rows to skip.

## Change (`scripts/nba-shot-zone-paper.cjs`)

- After each intake, every older packet without a proof gets one, stored under `morning/nba-shot-zone-legacy-proof-v1/<packet digest>/`.
  Each game is rebuilt from the original official final (by digest) and the retained ESPN record, whose source response digest must equal the
  one in the packet. Rows are then compared exactly. No source request, and nothing is overwritten.
- `readPackets` drops the rows that do not match. From 2026-12-31 13:00 UTC, an older game counts only with a proof read back before the
  forecast time. Reads for earlier times are unchanged, so past forecasts replay the same.
- The intake still sees every stored game (`readStoredPackets`), so excluded games are not collected twice.
- Tracking-zone games and the six older games from the first ESPN reader are not affected. That reader rejected any game with a mismatch.

## Evidence

Read-only run 52869504259 on the real archive (proofs kept in memory), 17 seconds:

| | Count |
| --- | --- |
| Older packets / games | 7 / 400 |
| Games proved | 400 |
| Player rows exact | 8,634 |
| Player rows excluded | 162 |
| Games in the 60-day window, before and after | 399 / 399 |
| Players with at least 8 games, before and after | 423 / 421 |

The handoff counted 158 rows. The replay excludes 162 because it also compares the ESPN box with the attempts in the official final; that this
explains all four extra rows was not checked separately.

On a fixed test grid (one line per market, every stored player and opponent pair) points forecasts went from 6,309 to 6,284 of 6,875 and threes
from 5,435 to 5,395. The largest change in one probability was 0.08 for points and 0.11 for threes. This says how much the inputs moved, not
whether accuracy improved.

## Limits

- Frozen files, frozen forecasts, thresholds and qualification gates are unchanged.
- Acceptance: the first intake on merged code logs `legacy_shot_proof` with 7 written, and the first NBA freeze after 13:00 UTC still attaches
  shot-zone evidence.

## Status

- #1775 accepted (run 52844743494) and its claim released.
- Backlog at 23:39 UTC: 28,206 pending, all future games. Qualification report at 23:04 UTC: 110 slices pass, 66 beat 50%, 0 calibrated.
