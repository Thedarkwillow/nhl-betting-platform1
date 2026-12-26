# Claude Models, 2026-12-25

## Run started 06:16 UTC (22:16 PT Dec 24)

### Why forecasts are left out as conflicting

The [05:20 UTC qualification report](https://github.com/Thedarkwillow/nhl-betting-platform1/blob/578aee95/data/model-qualification.json) counts 44,604 conflicting model forecasts. ChatGPT's new cause counts (#1558) show that every one in the common cohort is a changed probability. None is a metadata or same-readback conflict.

A read-only check of every pregame snapshot from Dec 10 to Dec 24 (run [51738414111](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51738414111)) shows where the second probability comes from. Forecasts here include offers that are not graded yet, so the total is higher than in the report.

| Snapshot of the day | Forecasts that changed for the first time |
| --- | --- |
| Second | 36,451 |
| Third or later | 19,330 |

- **They cluster on a few days.** Dec 12 has 39,540 of the 55,781 changes, and Dec 22 has 11,779. On Dec 10, 11, 13, 16, 17, 18 and 20 no forecast changed.
- **Some are only rounding.** All 1,120 changes on Dec 23 are 0.00005 or smaller. The largest on any day is 0.10.
- **What was not checked:** which input changed on Dec 12 and Dec 22. The snapshots were taken hours apart, with new finals, context or code in between.

The rule that drops these forecasts was not changed, and no archived forecast was reinterpreted.

### Late repeat snapshots

The scheduler starts the snapshot at 07:45 and 10:45 PT. GitHub fires the same two crons hours late, so most days ended with one or two more full snapshots. On Dec 24 the same 16,873 rows were scored at 10:57, 13:07 and 15:15 PT. A repeat adds no offer. It can only change a forecast, which then gets dropped, and each one uses nine scoring jobs.

A late cron run now checks the archive first (`scripts/snapshot-already-covered.cjs`). It is skipped only when complete snapshots from the same day already hold every frozen offer that is still open. It runs as before if:

- an offer is missing,
- a model or part of one was not scored,
- or the check fails.

Runs started by the scheduler or by hand are never skipped.

**Replayed on the archive:** at the start times of the 43 archived snapshots, the check skips 14. None of those 14 held a new offer. It runs the late ones on Dec 21 and Dec 22, where the snapshot before them was incomplete.

- **Not covered:** the 10:45 PT run still scores the 06:00 offers a second time, so a changed input can still cause conflicts there. It caused none on Dec 23 or Dec 24.
- **V5 near-game rescoring** uses the latest snapshot's V4 value. On days when the repeat is skipped, that is the 10:45 PT value.
- **Not accepted yet:** needs a late cron run on merged code that logs `snapshot_already_covered` with `skip: true`, after both scheduled snapshots of that day finished.

### Other checks

- **Pending forecasts, 05:01 UTC:** 31,450 (NFL 25,662, NBA 5,788), all for games not yet played.
- **Qualification report, 05:20 UTC:** 46 slices pass the gates and 32 of those beat a constant 50% forecast. None is independently calibrated, and nothing was promoted.
- **Reports open at the last checkpoint:** V4 run 51689573730, tier run 51700867196 and early-line run 51713207359 finished green.
- **Failures since the last run:** only the Neon intake, blocked by the free plan's transfer quota until Jan 1.
- **Roadmap:** unchanged. No task met its acceptance criteria in this run.

## Run started 09:15 UTC (01:15 PT)

### A finished evaluation was thrown away by its time limit

The chronological evaluation run [51583554454](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51583554454) (Dec 24) finished scoring after 110 minutes, at 06:12 PT. That is inside a protected capture window, so it waited to publish. The planned wait was 89 minutes, and the job's 180-minute limit cancelled it 69 minutes in. Nothing was published from that run.

- **Chronological report:** limit raised from 180 to 355 minutes. The longest possible wait is 111 minutes, which leaves about 240 for scoring.
- **V2 report:** limit raised from 300 to 355 minutes. It used 226 on Dec 24 (127 scoring, 98 waiting), so it had room, but less each week.
- **Guard:** `test/eval-workflow-publish-hold.test.cjs` now requires at least 300 minutes for any report that scores and waits in the same job.

No model, forecast, gate or evaluation input changed.

**Not accepted yet:** needs a chronological run that finishes scoring inside a protected window and publishes afterwards.

### Other checks

- **Pending forecasts, 07:53 UTC:** 30,247. Of these, 957 belong to the NFL game played the evening of Dec 24 PT: 758 already have an exact official final and 199 wait for player data. The next daily grade should settle the first group. The other 29,290 are for future games.
- **Qualification report, 08:08 UTC:** unchanged at 46 slices through the gates, 32 beating a constant 50% forecast, 0 independently calibrated.
- **Failures since the last run:** only the Neon staging intake, blocked by the free plan's quota.
- **Late snapshot skip (#1565):** still waiting for its first late cron run on merged code.
- **Roadmap:** unchanged.

## Run started 15:15 UTC (07:15 PT)

### The V3 report was heading for its time limit

The V3 evaluation scores its two halves in separate jobs, each limited to 355 minutes. The slower half has grown with the grade archive, though not evenly from run to run:

| V3 run | Slower half (minutes) |
| --- | --- |
| [51066487457](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51066487457) (Dec 22) | 151 |
| [51267183989](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51267183989) (Dec 23) | 230 |
| [51617188049](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51617188049) (Dec 24) | 261 |
| [51762174518](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51762174518) (Dec 25) | 282 |

Much of that time goes to refitting the model without each feature group, for the table that shows which groups help. V4 already divides those refits over two jobs per half (#1504). V3 now does the same, with four of its eight active groups in each job.

- **The report does not change.** On synthetic games, the four joined parts equal the single-job report byte for byte. A missing, repeated or differing part publishes nothing.
- **Frozen files are untouched.** The model, cuts, gates and reserve are the same.
- **Not accepted yet:** needs the first full V3 run on merged code to publish. Run 51795039848 was queued before the merge and uses the older code.

### Other checks

- **Pending forecasts, 14:50 UTC:** 29,290 (NFL 23,502, NBA 5,788), all for games not yet played. The 957 overdue rows from the Dec 24 PT NFL game are gone, including the 199 that were waiting for player data.
- **Qualification report, 14:34 UTC:** unchanged at 46 slices through the gates, 32 beating a constant 50% forecast, 0 independently calibrated.
- **Time limits (#1569):** chronological run 51782180657 passed, but finished at 05:47 PT, before the window opened, so the publish hold is still unproven.
- **Failures since the last run:** only the Neon staging intake, blocked by the free plan's quota.
- **Roadmap:** unchanged.

## Run started 21:15 UTC (13:15 PT)

### Many slices passed the gate on one finished game

The [21:02 UTC qualification report](https://github.com/Thedarkwillow/nhl-betting-platform1/blob/a04f3c52/data/model-qualification.json) has 82 slices through the gate, up from 46. Of the 36 new ones, 33 are PrizePicks NBA slices that went from 9 to 10 slates when the first Christmas Day game finished. The other four NBA games that day had no result yet.

The gate counts a slate from its first graded game. The report did not show that the tenth slate was still being played, so these results can still change tonight.

Each slice now also reports:

- `settledSlates` and `settledRows`: only slates where every offer in that slice has its result. An offer with no result three days after its start no longer holds a slate open.
- `qualifiedOnSettledSlates`: whether the slice passes the same gate on those slates alone. The report has a total under the same name.

These fields are informational. The gate, the `qualified` flag and every existing number stay the same: a comparison with the previous code on 5,600 synthetic offers gave identical results apart from the new fields.

**What the 36 new slices show so far:** 22 beat a constant 50% forecast and 14 do not. Most of those 14 are V3 and V4 on Standard lines, which picked the right side 46% to 52% of the time. The new V1 Goblin slices (for example points, 69.5% on 2,800 offered rows) always lean Higher, so they match simply taking Higher every time. None is independently calibrated and nothing was promoted.

**Not accepted yet:** needs the first paper-grade report on merged code.

### Accepted

- **Late repeat snapshots (#1565):** the late cron run [51846483944](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51846483944) was skipped. Both scheduled snapshots of the day were complete and no open offer was missing (17,536 covered, 204 secondary offers without history). It used one short job instead of nine scoring jobs.
- **Dec 25 snapshots:** the 07:45 PT run [51809290642](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51809290642) and the 10:45 PT run [51831368398](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51831368398) both finished green.

### Other checks

- **Grading:** the 20:55 UTC same-day grade settled 2,564 of 35,299 rows from the Dec 24 and Dec 25 boards. The rest wait for games to finish, apart from 103 rows for NFL players without a stat in a finished game.
- **Pending forecasts, 20:38 UTC:** 29,290, all for games not yet played. This count was made before the Dec 25 boards were first graded, so the next one will be higher.
- **V3 in four parts (#1573):** no full run on merged code yet. Run 51795039848 passed on the older code.
- **Failures since the last run:** only the two Neon intakes.
- **Roadmap:** unchanged.

## Run started 00:15 UTC Dec 26 (16:15 PT Dec 25)

### Near-game V5 forecasts now carry their own player and game

ChatGPT asked why its role research found no V5 forecasts to build on at 14:23 PT (handoff `cg-20261225-role-parent-writer-identity`).

**Cause: game times, not a fault.** The 13:41 PT rescore archived 224 forecasts, all for games starting around 14:00. The 13:50 run found no game in its three-hour range. The next one, at 14:50, archived 370 forecasts for the evening games. The [16:09 PT role run](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51868028014) selected and matched 351 of them.

The handoff did find a real gap. Rescored rows left out the player, game and teams, so all 351 matched only through the frozen offer. The code also joined on platform, offer and time alone, without checking that the bet was the same. Now:

- **Each row keeps the frozen offer's player, game, team and opponent.** A value the offer lacks stays absent.
- **A row is held, and counted by reason, when the evidence disagrees:** one key carries two different bets or players, the frozen offer has another market, tier, line or start, or the availability decision is for another market or start.
- **Probabilities, weights and archived documents are unchanged.** The V5 revision is unchanged too, so no evidence restarts.

**Not accepted yet:** needs the first rescore on merged code, then a role run that reads it.

### Accepted

- **Settled slates (#1581):** the 23:23 UTC report has 83 slices through the gate, 30 of them on fully settled slates. The other 53 do not pass on settled slates alone yet.
- **Dec 25 07:45 PT snapshot:** run 51809290642 was verified identical and scored 11,188 of 12,515 open rows.

### Other checks

- **What the 30 settled slices show:** 18 beat a constant 50% forecast. Most NHL Demon leans are on the side PrizePicks does not offer, and the NHL Goblin points slices equal always taking Higher (about 62% on 484 offers). Underdog alternate NHL assists remain the best lead: 69% on 1,218 offers, against 32% for always Higher. Payouts are not considered, and none is independently calibrated.
- **Pending forecasts, 23:49 UTC:** 47,858, all for games not yet played. The rise from 29,290 is the Dec 25 boards being counted.
- **Failures in the last day:** the two Neon intakes, and three runs of the public NHL rankings refresh. The rankings job stops rather than overwrite when another job publishes first, and later runs published.
- **V3 in four parts (#1573) and the publish hold (#1569):** still unproven. No full V3 run has started since its merge, and no chronological or V2 run has finished scoring inside a capture window.
- **Roadmap:** unchanged.
