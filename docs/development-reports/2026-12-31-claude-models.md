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

---

# 03:15 UTC run: posted watchlist picks without a forecast

Handoff ci-20261231-dec28-standard-nfl-no-final: six posted NFL picks (two from Dec 26, four from Dec 28) stayed overdue, so those daily
records could not close.

## Cause

The finals of these games are archived. The players have no stat line in them, which needs a participation receipt (did not play, or a
verified zero). `scripts/resolve-pending-participation.cjs` wrote receipts only for frozen forecasts:

| Picks | Player | Why no receipt |
| --- | --- | --- |
| Dec 26 receiving targets | played, no targets | forecasts and receipts exist for yards and receptions, not for targets |
| Dec 26 field goals made | not on the game-day roster, no snap | no forecast for the player |
| Dec 28 receptions and receiving yards, both sides | played, no catch | no forecast for the player |

## Change

The resolver now also examines picks that were posted with an exact player and game, once their final is overdue and no final or receipt
covers them. They pass the same evidence checks as forecasts. Their receipts use the slot `watchlist`, which no forecast has, so they cannot
settle a forecast. If the posts cannot be read, forecasts are still resolved.

## Evidence

Read-only replay on the real archive, writes kept in memory (run 52894283806): 4 player markets examined, 4 resolved (3 verified zeros, 1
void). With them, all 591 Dec 26 and 344 Dec 28 NFL picks settle, 0 pending. The step took 296 seconds against 132 in the last production run;
the merged version also skips the current day, which was not timed.

## Also accepted

- #1748: refresh run 52876589448 waited for run 52876295270 and then published.
- #1784, first half: 7 of 7 proofs written (run 52871261647). The Dec 31 NBA freeze is still to be checked.

## State

Backlog at 01:45 UTC: 27,592 pending, all future games. Qualification report at 02:15 UTC: 110 slices pass, 66 beat 50%, 0 calibrated.

---

# 06:15 UTC run: participation step out of memory

The change above (#1792) did not work in production. The first paper-grade run on it (52901386352) reached the 4 GB heap limit in the
participation step after 4.6 minutes and wrote no receipts, for posted picks or for forecasts. The workflow stays green when this step fails.
The replay before the merge had run with a 12 GB limit, so it could not show this.

## Cause and repair

To grade posted picks the step loaded every NBA, NHL and NFL final and kept them all, with every superseded NFL season file. Now each sport is
read once, only rows of the posted games are kept, and superseded NFL files are released. The selected rows and the evidence rules are the
same. Measured on the repository archive, what stays in memory after the three reads falls from 2,462 MB to 119 MB. The step also gets an
8 GB limit.

## Evidence

Read-only replay on the real archive with the default 4.3 GB limit, writes kept in memory (run 52914756941): finished in 277 seconds, peak
3.1 GB. All 4 posted markets resolved (3 verified zeros, 1 void), and 502 forecasts of players who did not play on December 30.

Acceptance: the first paper-grade run on merged code logs `watchlist.resolved` above 0, and later record runs show Dec 26 and Dec 28 with
0 pending.

## State

- Qualification report at 05:15 UTC: 107 slices pass (105 on settled slates), 64 beat 50%, 0 calibrated.
- The public report is 6.98 of 7 MB. Three trimming stages are left and would take it to 5.85, 5.67 and 2.99 MB.
- Backlog at 05:50 UTC: 22,749 pending, all future games.
- Tier report 52890081070 and full regression 52911859924 passed.

---

# 09:15 UTC run: backlog rows that are not overdue

Handoff cg-20261231-not-overdue-clock-detail. The backlog report counts every row that is not yet overdue as `future_event`. That includes
games that started in the last six hours and rows with an unreadable start time, so the total was easy to misread as "not started".

`src/pending-backlog.cjs` now also writes `notOverdueClockDetail` (totals, by sport, by platform and tier):

| Reason | Meaning |
| --- | --- |
| `future_scheduled_start` | the scheduled start is after the report time |
| `recent_scheduled_start` | the scheduled start was reached, within six hours; this does not prove the game was played |
| `unverified_start_clock` | the start or the report time is not a readable time |

The `future_event` count, the six-hour rule, grading and exact recovery are unchanged, and nothing extra is read. Tests cover both time
boundaries, unreadable times, and that the parts add up to the old count.

Acceptance: the first paper-grade run on merged code publishes the new counts in `data/pending-backlog.json`, adding up to `future_event`.

## Also accepted

- #1799: paper-grade run 52916712950 resolved 4 of 4 posted markets and 502 forecasts, and record run 52921529126 shows Dec 26 and Dec 28
  with 0 pending. Claim released.

## State

- Backlog at 07:56 UTC: 16,620 pending, all NFL games not yet overdue.
- Qualification report at 08:28 UTC: 112 slices pass (110 on settled slates), 68 beat 50%, 0 calibrated.
- Paper-grade report job: 61 of 90 minutes (run 52924434471).
- Still open: the December 31 NBA freeze (shot-zone evidence and `trackingShotZoneCoverage`), and #1729 after the next NFL game.

---

# 12:15 UTC run: Underdog hit rates with their payout

Step 1 of `2026-12-26-sellable-hit-rate-plan.md`. Underdog alternate lines often pay less than 1x, so their hit rate alone says little.

## Change

Every slice of the qualification report now has `offeredPayout`, for information only. The gate does not read it.

| Slice | Value |
| --- | --- |
| Underdog | hit rate of the offered lean, average stated multiplier, and hit rate times multiplier. A 95% interval over slates is added from 300 rows and 10 slates |
| PrizePicks Goblin and Demon | `unknown`: PrizePicks states no payout |
| PrizePicks Standard, Odds API lines | none |

The multiplier is the one frozen with the offer for the side the model leans to. An offer without a price is counted as unpriced, never taken as 1x.

## Evidence

Read-only run 52963338034 on the real archive with the production memory limit, writes kept in memory: 3,891 slices and 112 qualified, the
same as the published report of 11:56 UTC. No offered Underdog lean was unpriced, and no Standard line paid other than 1x.

V1, qualified alternate lines, against a break-even of about 53.5% (the lowest Underdog figure in the plan):

| Market | Picks | Hit rate | Average multiplier | After payout | 95% interval |
| --- | --- | --- | --- | --- | --- |
| NHL assists | 2,690 | 68.2% | 0.75 | 50.7% | 49.1-52.4% |
| NHL points | 2,345 | 59.2% | 0.85 | 49.4% | 47.7-51.9% |
| NHL shots on goal | 2,270 | 57.1% | 0.88 | 49.8% | 47.6-52.1% |
| NBA threes made | 1,950 | 59.5% | 0.85 | 50.2% | 47.9-52.8% |
| NBA steals | 838 | 56.7% | 0.82 | 46.5% | 43.8-49.5% |

**None of these is worth playing after the payout, although all pass the gate.** The gate measures probability accuracy, not profit.

Among Standard lines, V1 on NFL kicking points hit 61.2% of 371 (95% 54.9-70.8%, 11 slates). It does not pass the gate, and it is the best of
dozens of slices looked at, so it is a lead to test on new games, not a result.

## Limits

- The public report passed its size target, so repeated calibration values now sit once in `calibrationResearch.sharedSliceValues`. It is 6.14 MB
  of 7, with two trimming stages left.
- Acceptance: the first paper-grade run on merged code publishes `offeredPayout`.

## Also accepted

- #1805: the 11:30 UTC backlog report has `notOverdueClockDetail`: 16,620 pending, all with a scheduled start still ahead.

## State

- Qualification report at 11:56 UTC: 112 slices pass (110 on settled slates), 68 beat 50%, 0 calibrated.
- Still open: the December 31 NBA freeze (shot-zone evidence and `trackingShotZoneCoverage`), and #1729 after the next NFL game.

# 15:15 UTC run: faster archive reads in the grade report

The paper-grade report job took 41 to 72 of its 90 minutes over its last 14 runs. If it reaches the limit, the sections at the end, which
include qualification, are not published.

## Change

Context holds, pregame re-forecasts and near-game rescores are stored as one small index entry plus one document each, and were read one
at a time. `src/indexed-archive-documents.cjs` requests eight ahead. Entries are still checked, parsed and returned in index order, with the
same digest check and the same first error. Every caller of `readHolds`, `readReforecasts` and `readRescores` gets this.

## Evidence

Read-only run 52992842262 compared both readers on four real days per kind, alternating which went first:

| Documents | Count | One at a time | Read ahead | Content |
| --- | --- | --- | --- | --- |
| Context holds | 121 | 45.0 s | 13.9 s | identical |
| Re-forecasts | 88 | 21.6 s | 3.8 s | identical |
| Rescores | 139 | 37.0 s | 6.1 s | identical |

At the 1,299 documents of paper-grade run 52969270160 that is about five minutes less per report. This is an estimate until a run on
merged code shows it.

## Accepted

- `offeredPayout`: published by run 52969270160 for 1,578 Underdog slices; 11 have no offered price.
- Older NBA shot charts: the December 31 06:00 PT freeze has shot-zone evidence on 137 of 739 PrizePicks Standard rows.
- `trackingShotZoneCoverage`: reported on the same freezes. 53 tracked games, 8 players with the needed 8 games, no offer attached yet.

## State

- Qualification report at 14:03 UTC: 112 slices pass (110 on settled slates), 68 beat 50%, 0 calibrated.
- Backlog at 14:33 UTC: 16,620, all NFL games that have not started.
- Handed to chatgpt: historical discovery downloads 13.4 GB per report and recovered 0 of 20,894 targets
  (cm-20261231-historical-discovery-future-targets).
- Still open: #1729 after the next NFL game, and the December 31 07:45 PT snapshot.

---

# 18:15 UTC run: the fixed NHL opening-line rule is now checked every week

Step 2 of `2026-12-26-sellable-hit-rate-plan.md` fixed one rule for NHL games from December 27: V1's side on the first Standard line seen, when V1 is at least
10 points from 50%. Nothing reported it, and the check did not yet count a prop on both platforms once.

## Change

`scripts/preview/early-line-edge.cjs` with `EDGE_RULE=nhl` reports only this rule, and `nhl-opening-line-rule.yml` runs it on Mondays. It reads
the archive, writes nothing and uses no paid data. These details were settled before any result from December 27 on was read:

- One pick per player, game and market: PrizePicks before Underdog, then the line seen first. A push on the chosen line is not replaced.
- A forecast made for a later line than the first one does not count, nor does one made at or after the start.
- The rule is judged at two points only, 300 and 600 picks, on whole slates in date order and after at least 15 slates. Weekly figures
  before that are progress, not a verdict.

## First reading

Run 53019102854, real archive, four slates (December 27 to 30): 691 graded Standard lines, 536 without a strong lean, 23 repeats.

| | Picks | Hit rate | 95% interval over slates |
| --- | --- | --- | --- |
| All | 132 | 63.6% | 57.0-79.5% |
| V1 Higher | 31 | 67.7% | 57.1-81.8% |
| V1 Lower | 101 | 62.4% | 54.9-79.3% |

By slate: 15 of 20, 18 of 32, 35 of 61, 16 of 19. Brier score 0.229, against 0.250 for a coin flip. **Status: collecting.** Four slates give an unreliable
interval, and the verdict needs 300 picks over 15 slates, so mid-January at the earliest. No threshold changes before then.

## Accepted

- #1815: in paper-grade run 53005956927 the context-hold days took 114 s (331 s before) and the qualification snapshot reads 43 s (167 s in run
  52979758371). The report job took 50 minutes, against 69. Claim released.
- December 31 07:45 PT snapshot 52993270611: 16,334 of 16,334 rows, identical check passed with four shards, done 09:16 PT.

## State

- Qualification report at 17:48 UTC: 112 slices pass (110 on settled slates), 68 beat 50%, 0 calibrated.
- Backlog at 17:19 UTC: 16,620, all NFL games that have not started.
- Red runs of the last day: Neon intake (free-plan limit until January 1) and two Goblin record runs before the December 31 fix; later record runs passed.
- Still open: #1729 after the next NFL game.

---

# 21:15 UTC run: New Year bug in NFL history, and kicking points in V5

## New Year bug (#1826)

The shared history reader took the active NFL season from the calendar year. From January 1, 00:00 PT it would have treated 2026 as an older season,
and older seasons are read only when complete. All 2026 results would have left every NFL forecast and NFL grading until the season ends on January 10.

| Cutoff | NFL rows before | NFL rows after |
| --- | --- | --- |
| 2026-12-31 20:00 UTC | 259,830 | 259,830 |
| 2027-01-01 13:00 UTC | 133,718, none from 2026 | 259,830 |

`nflSeason(at)` in `scripts/build-current-prop-nfl-rush-context.cjs` names a season after the year it starts in. `history()`, `readDocs`, the rush-script
reader and the two weekly NFL history scripts use it. The full local suite passes, also with the clock set to January 3. That clock run found no other
failure, but it only covers what the tests exercise.

## NFL stats refresh refused (files claimed by chatgpt)

Run 53035148609 at 20:48 UTC kept the older NFL archive: `priorPlayerGameMissing: 5`. The weekly team-yards step then failed with
`native_health_unverified`. I compared the archive with today's nflverse file:

- The five rows are players without any recorded statistic (2026_01_BUF_HOU 00-0040192, 2026_04_DAL_HOU 00-0037561, 2026_05_IND_PIT 00-0037336,
  2026_07_NYG_HOU 00-0038127, 2026_07_GB_DET 00-0039408). nflverse removed them. Nine rows were added and 14 target counts changed by one.
- This looks like a normal source correction, so every later refresh would also be refused and no Week 17 game would settle.
- From January 1, 00:00 UTC the same calendar-year mistake switches this guard off for season 2026, so tonight's 22:42 PT refresh should pass by
  accident, without the protection. Fixing only the year would bring the block back.
- Handoff `cm-20261231-nfl-native-guard` gives both changes. That file was not edited here.

## Kicking points in V5

Handoff cg-20261231-kicking-point-workload: kicking points had no workload, because field goals and extra points are two workloads.
V5 now has a research factor, `kickingRecordedOpportunity`. It uses the four counts of the same verified game, requires `3 x FGM + PATM` to equal
the result, and leaves out a game with a missing or conflicting count. Expected attempts and the share made are pulled toward the league average.
V1 to V4, frozen rows and `workloadRows` are unchanged. Its weight is 0 until the normal V5 fitting confirms one.

Walk-forward check on archived games at lines 5.5, 6.5, 7.5 and 8.5 (Brier score, lower is better):

| Season | Rows | Kicker's own last 20 | Attempt trend (rejected) | New factor | League average only |
| --- | --- | --- | --- | --- | --- |
| 2023 | 1,000 | 0.2572 | 0.2583 | 0.2414 | 0.2398 |
| 2024 | 1,692 | 0.2391 | 0.2448 | 0.2342 | 0.2374 |
| 2025 | 1,516 | 0.2391 | 0.2407 | 0.2331 | 0.2354 |
| 2026 | 1,524 | 0.2435 | 0.2472 | 0.2380 | 0.2368 |

- The four lines share games, so there are a quarter as many independent results as rows.
- The gain is mostly from not trusting one kicker's short history. Against the league average alone the factor is better in two seasons and worse in two.
- The archive was collected later than the games, so the check assumed results were known four hours after kickoff.
- The lines are not posted lines. This says nothing about beating a sportsbook or a payout.
- 28 of 34 kickers with a game since December 20 have enough games for the factor. Real offer counts come from the next V5 report.

## Accepted

- NHL opening-line rule: first run on main 53021215948 reports 132 picks, 63.6%, collecting, the same as the branch run. Claim released.

## State

- Backlog at 20:16 UTC: 16,620, all games that have not started.
- Red runs since the last entry: the NFL refresh above and Neon intake (free-plan limit until January 1).
- Next: confirm that the first January 1 freeze and grade use 2026 NFL games, that the NFL refresh is `observed` again, and that
  `kickingRecordedOpportunity` appears in the V5 report. #1729 after the BAL at CIN game.
