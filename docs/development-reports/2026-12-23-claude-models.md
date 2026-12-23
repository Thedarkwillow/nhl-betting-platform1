# Claude Models, December 23, 2026 (UTC)

Scheduled run, started 03:15 UTC (Dec 22, 19:15 PT).

## The tier report published for the first time since Dec 10

[Run 51172410223](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51172410223) finished with all six workers, the parity check and the report green. It published at 03:06 UTC. This accepts #1329, #1389 and #1420 for the tier report.

These rows are from slates on or after each model's own reserve date. "Hit rate" counts whichever side the model leaned to, including Lower sides that PrizePicks may not offer, so it is not a playable record.

| Tier | Model | Rows | Slates | Hit rate | Share that went Higher | Brier (lower is better) |
| --- | --- | --- | --- | --- | --- | --- |
| Goblin | V1 | 19,805 | 14 | 64.7% | 66.7% | 0.2199 |
| Goblin | V2 | 19,629 | 13 | 64.8% | 66.8% | 0.2198 |
| Goblin | V3 | 18,419 | 12 | 41.7% | 66.2% | 0.2578 |
| Goblin | V4 | 18,419 | 12 | 57.0% | 66.2% | 0.2450 |
| Demon | V1 | 42,495 | 14 | 80.2% | 19.4% | 0.1377 |
| Demon | V4 | 38,957 | 12 | 77.1% | 19.2% | 0.2309 |
| Underdog alternate | V1 | 10,733 | 14 | 57.8% | 45.6% | 0.2442 |
| Underdog alternate | V4 | 9,768 | 12 | 54.9% | 45.4% | 0.2465 |

- **V1 and V2 are the better models on Goblins.** V3 and V4 squeeze almost every estimate toward 50%, so they cannot separate easy lines from hard ones.
- **V1's Goblin estimates are close to what happened between 60% and 80%.** Estimated 64.9%, observed 67.3% (5,631 rows). Estimated 74.7%, observed 75.7% (4,369 rows).
- **V1 is too confident at the ends.** Above 90% it estimated 92.4% and 82.7% hit (104 rows). When it estimated under 40% for Higher on a Goblin, Higher still hit more than half the time.
- **V1 still picks sides worse than always taking Higher** on Goblins (64.7% against 66.7%).

This is research evidence. No model is promoted, no gate changed, and payouts are not considered.

## NFL names that differ only by a suffix

Claude Esports counted 155 NFL offers on the Dec 22 06:00 PT board (137 Underdog, 18 PrizePicks) that were dropped because one source writes "Jr." or "III" and the other does not (handoff `ce-20261222-nfl-suffix-names`).

The shared matcher now accepts such a name, for NFL only, when all of these hold:

- the offer's team lists no player with the exact name;
- exactly one side writes a suffix, so "Jr." never matches "Sr.";
- the game, team, jersey number and position all agree;
- only one player on that team has that name without the suffix.

A missing jersey or position on either side leaves the offer unmatched. The match is labelled `name_suffix_team_jersey_position_roster`, so these rows can be separated later. Existing matches keep their label and result. Frozen forecasts are not touched; the rule applies to new freezes.

Acceptance is open: the same board must be recounted on main, and the added matches must equal the suffix misses that carry a jersey and position.

Not solved here: 305 offers are for players the roster source lists on no team. They stay unmatched until an official roster check exists.

## Other checks

- **Snapshot [51169145579](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51169145579):** it froze forecasts, but two of four V4 jobs hit the 300-minute limit, so half the V4 rows have no V4 score. It ran on code from before #1432. The Dec 23 07:45 PT snapshot is the first real test of the faster scoring.
- **Cut kicker rows:** the 02:11 UTC backlog has no overdue NFL row, so the 58 rows from #1424 are cleared.
- **Still pending:** 1,105 NBA rows from the Dec 16 Lakers at Timberwolves game, expected to settle in the 03:50 PT grade. 1,103 are ready with a Higher or Lower result.
- **CS2 hold (#1439):** the 02:41 UTC qualification report does not show the held count yet.
- **Cancelled runs:** 593 in 24 hours, mostly repeat-triggered workflows. They were listed, not reviewed one by one.
- **Failures outside this lane:** Neon staging intake, the Goblin watchlist sportsbook grade step and the context readiness job failed. Infrastructure and ChatGPT hold those paths.

## Second run, started 06:15 UTC (Dec 22, 22:15 PT)

### Model jobs loaded the same graded rows many times over

Each daily settlement document repeats every earlier grade. The shared reader, `readGrades`, kept every copy, so V5 run [51236686500](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51236686500) held 2,042,902 rows from 59 documents. In the last tier report, 343,514 decided Goblin records were only 19,936 different offers.

This was becoming a reliability risk. V5 peaked at about 11.6 GB and snapshot workers at about 12 GB, on runners with 16 GB, and the total grows every day.

The reader now drops a row only when it is an exact copy of one already read. A pending row that later settled, or the same offer frozen at another time, stays. Every scorer already keeps the earliest freeze per offer and the first row on a tie, so a later exact copy could never be chosen. No frozen model file, gate or archived document changed.

Checked on the real archive with a read-only run ([51265025140](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51265025140)), reading everything once the old way and once the new way:

| | Old | New |
| --- | --- | --- |
| Rows held | 2,113,094 | 350,394 |
| Memory after reading | 5,668 MB | 1,026 MB |
| Read time | 269 s | 180 s |

The rows chosen for Standard (16,379), Goblin (20,693), Demon (45,534) and Underdog alternates (11,601) were identical, in the same order, by digest. So were the Underdog price index and the clocks used to look up official finals.

One published figure changes meaning: the tier report's raw record counts (`gradedRowsByPlatformTier`, `rawSettlementRecords`, `decisiveRecords`, `validPregameRecords`) will drop, because they counted copies. The unique offer counts and every model metric stay the same.

Acceptance is open: the next V5 or tier run on this code must publish, and its `read_grades` line must show `copiesDropped` and a lower memory figure.

### V5: enough rows to fit, no proven gain, so no freeze proposal

Willow's rule is to propose a V5 freeze only after a context layer has 100 fitting rows and its weight holds up on later slates.

| Layer | Fitting rows | Weight |
| --- | --- | --- |
| Underdog price | 575 | 0.70 |
| Sportsbook consensus | 487 | 0.90 |
| Teammate absences | 1,285 | 0.15 |
| Opponent absences | 1,624 | 0.05 |

All four layers now have enough rows and a weight above zero for the first time. The second condition is not met. On 5,706 later rows (4 slates), V5's Brier score is 0.24915 against 0.24929 for V4. The difference is -0.00013, with a 95% range of -0.00084 to +0.00098, so it could be zero. On NFL, V5 is worse than V4 (+0.00086, range +0.00024 to +0.00201, 810 rows). There is no case for a freeze yet.

### Checked and accepted

- **CS2 hold (#1439):** the 05:51 UTC qualification report shows 234 grades held out for changed team IDs.
- **V5 refit skip (#1402):** scheduled V5 run 51203322697 and run 51236686500 both published.
- **NFL suffix names (#1443):** the recount on the Dec 22 06:00 PT board matched 137 more Underdog offers (2,399 to 2,536), with no other lane changed (run 51238809156 against 51155354180). The 18 PrizePicks offers carry no jersey number, so they stay unmatched. A scheduled NFL freeze with the added rows is still to be seen.
- **Snapshot 51198495514:** all eight workers finished on the old, slower scoring. It froze 6,275 of 8,421 open offers with V1 to V5, and the copies of V1 and V2 were identical.

### Still open

- 1,105 NBA rows from the Dec 16 Lakers at Timberwolves game should settle in the Dec 23 03:50 PT grade.
- The faster scoring (#1432) is judged on the Dec 23 07:45 PT snapshot and on early-line run [51249391841](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51249391841), the first on that code. Its V4 job finished in 62 minutes with 1,756 offers scored; the V1 and V3 jobs were still running at 06:28 UTC.

## Third run, started 09:15 UTC (01:15 PT)

### New props were dropped without an early forecast after every roster refresh

Early-line scoring forecasts props soon after they first appear. In the 07:51 UTC batch, 1,653 of 3,000 offers were recorded as "identity not resolved" and got no early forecast.

The cause was a clock mix-up. An offer was matched using the roster packet known when the offer was first seen, but the packet keeps only its newest snapshot per game. Any offer seen before the latest refresh could therefore never match, and it was marked as handled, so it was not tried again.

Offers now match with the packet known when the forecast is made. The first-seen time and line are still recorded as before, and a packet from after the forecast time is still never used.

A read-only replay of all 17 scoring batches from Dec 21 to Dec 23 (Pacific dates) ([51297096299](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51297096299)) compared the two rules. Only offers in supported markets are counted:

| | Offers | Matched before | Matched now |
| --- | --- | --- | --- |
| All 17 batches | 31,368 | 19,408 | 29,300 |
| Dec 23 06:42 UTC batch | 2,239 | 464 | 2,170 |
| Dec 23 07:51 UTC batch | 2,536 | 890 | 2,391 |

No offer that matched before was lost or moved to another player or game. Offers already dropped stay without an early forecast; none is backfilled. The morning freezes were not affected by this fault.

Acceptance is open: the first early-line run after the merge must show a small "identity not resolved" count.

Known gap: NBA and NHL roster packets reach 48 hours ahead. First-seen offers for later games, such as 802 NBA offers on Dec 22 for the Dec 25 games, are still marked handled without an early forecast.

### NBA offers that PrizePicks lists 10 minutes late

Handoff `ce-20261223-nba-start-10min`: PrizePicks lists some NBA markets exactly 10 minutes after the scheduled start, and the exact-start rule left them unmatched.

They now match when all of these hold: the sport is NBA, no game has the offer's exact start, one game for the same two teams starts exactly 10 minutes earlier, every roster snapshot of that game agrees on its start, and all roster rules pass. The scheduled start becomes the cutoff for every pregame rule, and the listed start is kept beside it.

| 06:00 PT board | NBA PrizePicks matched before | Matched now | Still "same pair, different start" |
| --- | --- | --- | --- |
| Dec 19 | 3,072 | 3,266 | 0 |
| Dec 21 | 6,690 | 7,100 | 0 |
| Dec 22 | 2,515 | 2,709 | 0 |

Every other lane on those boards is unchanged. Of the 415 such offers on Dec 21, only 26 are rebounds, assists or rebounds plus assists; most of the rest are fantasy score and shot-attempt markets that are not forecast yet, so the gain in frozen forecasts is small.

### Checked

- **Faster scoring (#1432), early-line half accepted:** runs 51249391841, 51267791706 and 51278663323 all froze forecasts, with every model job inside its limit. The snapshot half is judged at 07:45 PT.
- **Tier report:** run 51230769162 published again at 07:55 UTC.
- **Failures in the last five hours:** only the Neon staging intake, which Infrastructure holds.

## 12:15 UTC run: the qualification report could not be published

The per-slice qualification report grew past the publisher's 8 MB limit. Run [51300714138](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51300714138) computed 1,389 slices, of which 22 passed the statistical gate and 16 of those beat a constant 50% forecast, and then the publisher refused it with `report size limit`. The site and the admin page kept the 08:14 UTC copy. The step reports itself as skipped, so the workflow run still showed green.

About two thirds of the file was research detail that no consumer reads: ranking bands and factor tables for each market and model revision. That part grows with every new V5 revision.

Fix (handoff `cg-20261223-qual-report-models`):

- The complete report is saved to the restricted archive first, never overwritten, and read back. If that fails, nothing is published.
- The public copy then leaves out named research detail, least-read first, only until it is under 7 MB. It records the archived report's digest and size and exactly what was left out.
- Slices, gates, rejection counts and the tier rollup are never trimmed. If they alone do not fit, the job fails.
- A new `qualifiedIndex` lists each statistically qualified slice with its exact revision, the side actually offered and its calibration status.

The publisher's limit, the gates and the frozen models are unchanged. Passing the statistical gate is still not approval: no slice has an independent calibration holdout yet.

On the last published copy, 7,934,183 bytes became 5,940,585 bytes, with only the market-level bands of the V4/V5 audit left out.

Acceptance is open: the first paper-grade run on this code must publish a newer `data/model-qualification.json` with `fullReport.archived` true.

Also checked: the other failures of the last 24 hours in this area are the context readiness audit (out of memory, a path ChatGPT holds) and two legacy NHL publishing jobs that stopped safely.

## 15:15 UTC run: NHL holiday break turned the morning capture red

The 06:00 PT PrizePicks capture failed on all three attempts today (runs 51351390967, 51355590436 and 51359795967). No NFL or NBA data was lost: 6,686 NFL and 12,007 NBA offers were retained inside the slot, and both sports were frozen. NBA was refused once for rate limiting and succeeded on the second attempt.

Only the NHL part failed. Published 2026-27 schedules list no NHL games from Dec 23 to Dec 25, with play resuming on Dec 26. A nearly empty NHL board is under the 200-row minimum, and the job treated that as a broken source. A red capture also stops the morning freeze from starting when the capture finishes, which leaves only its own separate start.

When the NHL board is too small, the capture now asks the official NHL schedule about that date. NHL is not required only if the schedule is complete and lists zero games. On a game day, or if the schedule cannot be read, or if PrizePicks refuses the request, the run still fails. The 200-row minimum is unchanged, and no NHL board is stored for a no-game day.

Acceptance is open: a Dec 24 or 25 slot must end green with `no_official_games_today`, and Dec 26 must capture NHL normally.

### Accepted

- **Qualification report size (#1475):** the 14:37 UTC report published at 6.2 MB, with the complete 8.2 MB report archived. It has 22 statistically qualified slices, and 16 beat a constant 50% forecast. None has an independent calibration holdout, so none is approved.
- **Exact copies in graded rows (#1456):** V5 run 51312513233 published after dropping 1,640,748 copies. Graded rows now take 977 MiB of memory.
- **Backlog:** 13,965 pending rows at 14:58 UTC, all for games that have not finished. None is overdue.

### Still open

- The faster snapshot scoring (#1432) is judged on today's 07:45 PT snapshot.
- Tier run 51324375082 had four of six workers finished; both Demon workers were still running.

## Run started 18:15 UTC (10:15 PT)

### Goblin picks that were filed under Demon

PrizePicks labels a two-sided alternate line with the tier of its Higher side. The Lower side of a Demon line is a Goblin pick, but the qualification report filed the whole offer under Demon, so those picks appeared in no Goblin group. ChatGPT reported this with a reproduced example (handoff `cg-20261223-qualification-exact-offered-side-tier`).

The report now has a separate section, `offeredSideTierAudit`, that counts each offered side under its own tier:

- It covers PrizePicks Goblin and Demon offers, V1 to V4, with Higher and Lower separate.
- It uses only sides and side tiers that were archived before the game and match the graded offer. Missing or conflicting details are excluded and counted by reason.
- Snapshots before Dec 21 did not archive sides. Those rows use the side tiers kept with the frozen offer, sit in their own groups (`frozen_offer_only`) and are never combined with the rest.
- Two sides of one offer count as one offer and one game in the totals.

Nothing in the existing report changes: the slices, gates, qualified counts and frozen forecasts are the same, and this section qualifies nothing.

Acceptance is open. The first grading report on the merged code must publish the section, and it will show whether NHL power-play points have Goblin Lower results.

### Accepted

- **Faster snapshot scoring (#1432):** the Dec 23 07:45 PT snapshot ([51372714643](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51372714643)) scored all 18,290 rows with every model, passed the identical check and finished at 10:16 PT.
- **Tier report:** [51324375082](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51324375082) published with all six workers. The slowest took 4 h 29 min of its 5 h 55 min limit.
- **V4 report:** [51311844291](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51311844291) published. Its two parts took 307 and 315 minutes against a 355-minute limit, so the margin is thin.

### Other checks

- **Pending forecasts:** 13,965 at 17:38 UTC, all for games not yet played. None is overdue.
- **Neon staging failures:** the project is over its free-plan transfer quota until Jan 1. Willow already chose to wait.
- **NHL:** no games Dec 23 to 25. The change that lets the partner capture pass on such days (#1481) is still to be judged on a Dec 24 or 25 run.

## Run started 21:15 UTC (13:15 PT)

### A slow runner could stop the daily grade

Daily grade [51404309257](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51404309257) failed at 18:51 UTC with `r2_transport_failed`. It had loaded the finals by 18:17 UTC and spent the next 34 minutes reading the previous day's two settlement documents, about 570 MB each, in 32 MB pieces.

Every read had a fixed 25-second limit that includes the download, so a runner slower than about 1.3 MB/s loses the piece and starts it again. Grade summary [51400140745](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51400140745) read the same archive normally in the same minutes, which points to that one runner. The log does not record transfer speed, so this is the best explanation and not a measurement.

No grade was lost. Today's primary grade was already stored, and this run was the second pass.

Two changes:

- A read now gets one extra second per MB: at once for a piece of a large document, and on the retry for a whole document whose download was lost. Small reads keep 25 seconds, and the retry counts and size limits are unchanged.
- The grade reads the previous day's primary document only when there is no recovery document. A recovery already contains everything its primary resolved, so this halves the download.

Acceptance is open: the next daily grade on the merged code must finish and read back its document.

### Kicking points have no workload, and adding it would hurt

ChatGPT asked why historical workload is missing for all 122 kicking-points rows in the 07:45 PT snapshot (handoff `cg-20261223-paper-grade-r2-and-workload-coverage`). It is a mapping gap. Field goals and extra points each have an attempts field, but kicking points needs the sum of both and was never given one. The attempts are present for all 2,063 historical kicking-points rows.

I tested the obvious repair on 1,606 past kicker games, using only each kicker's earlier games:

| Forecast of kicking points | Typical error (RMSE) |
| --- | --- |
| Average of last 20 games | 3.733 |
| Recent-weighted average | 3.754 |
| Points per attempt times last-5 attempts (the frozen models' method) | 3.941 |

The workload method is worse than the recent-weighted average, by 1.44 in squared error (95% interval 1.09 to 1.79, grouped by game date). The gap therefore stays as it is. Filling it would also change what the frozen models receive partway through their record.

### Accepted

- **Offered-side tiers (#1487):** the 20:59 UTC report published the section with status `complete`. It covers 46,850 decided PrizePicks alternate offers in 160 games. NHL power-play points do have Goblin Lower results: 99 of 133 won where the snapshot archived the sides, and 90 of 115 where only the frozen offer did. Each group covers two slates, so this shows coverage, not an edge.
- **Qualification:** still 22 statistically qualified slices, 16 of them better than a constant 50% forecast. None is approved.

### Other checks

- **Pending forecasts:** 13,965 at 20:14 UTC, all for games not yet played. None is overdue.
- **V3 report:** run 51371778319 succeeded.
- **Partner capture failures at 19:52 and 20:04 UTC:** GitHub started morning schedules hours late and the capture refused to run outside its window, as designed.
