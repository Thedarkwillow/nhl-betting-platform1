# CS2 identities, Dota 2 grades and LoL forecasts (manual thread, Dec 26-28)

Asked for by Willow. PR #1613 merged Dec 26 01:34 PT; follow-up PR #1689. No frozen forecast, model or qualification rule changed.

## CS2: why 206 finished forecasts had no match
The 206 rows are 22 series (audit runs 51925449124, 51925865252).

| Cause | Series | Rows | Result |
|---|---|---|---|
| One team's label differs only by the word "esport" | 5 | 50 | Now matched |
| The dataset holds the match, but one player's stats are missing | 5 | about 44 | Now graded, except the missing player |
| The opponent was bound from one player last seen 58-60 days earlier, who had moved | 4 | about 29 | Pending. New forecasts refuse this |
| No match near the offered time in the dataset | rest | about 83 | Pending |

The team link still needs at least 3 of 5 earlier players, within 90 days, with one possible fit. A missing player is never void on an incomplete map, because the source, not the player, is absent.

| Run | Dataset | Rows | Graded | Void | Match absent | Newer than dataset | Not started |
|---|---|---|---|---|---|---|---|
| 51885877517, before | v16 | 661 | 236 | 46 | 206 | 173 | 0 |
| 51926734593, PR dry run | v16 | 661 | 303 | 85 | 132 | 141 | 0 |
| 52410571176, main | v17 | 692 | 377 | 103 | 133 | 70 | 9 |

374 decided Standard forecasts: model Brier 0.2417 and 54.8% correct; league average 0.2495 and 55.6%. Always taking Lower would be right 55.9% of the time. This is not an edge. The v17 grade-gap audit is in the scheduled run's report.

## Dota 2: Underdog grades from complete series
The strict grader needs a reviewed map order, which no source supplies for these rows, so it graded none (run 51921018626). `scripts/esports-dota-series-grades.cjs` settles a row only when the whole OpenDota series is present, its format is known, it was decided on its last map, and the team's own match list names the same maps. Results are research-only in `morning/esports-forecast-v1/series-grades/`.

Dry run 51926734591: 24 separate rows; 6 graded (4 Higher, 2 Lower), all 6 equal to the earlier unproven grades. 14 waited for newer OpenDota matches. 4 have no series between the bound team ids, though the players did play then under other ids. One series is no evidence of an edge.

Run 52422367696 (Dec 28, archive up to Dec 28 19:03Z): still 6 graded and 18 pending, with the reason now counted:
- 4 rows: the player played in the window, but the bound team id did not.
- 14 rows (3 bound sides): neither bound team id, nor the player, has an archived map in the window, and the two ids have no meeting within 7 days. Whether the series moved or OpenDota lacks it is not known.

PrizePicks Dota 2 estimates stay ungraded (`ce-20261223-dota-partner-event-proof`).

## LoL: pregame forecasts
`scripts/esports-lol-offers.cjs` needs one GRID Open Access series within 90 minutes, both current rosters, and one exact gol.gg name. It grades from the finished GRID series with GRID's own game numbers. It runs after each partner capture and new-prop poll.

Read-only checks (runs 51926734661 and 52422367565):
- GRID: 76 series in the next 60 days, the first on 2027-01-15 16:00Z. Every finished series tested could be graded (4 of 4 checks).
- History: 24,229 games. Walk-forward test on 26,169 player series against a recent-average line, not a real offered line: model Brier 0.2390, recent average 0.2479.
- gol.gg: both player lists failed on Dec 26 with no recorded cause, and loaded on Dec 28. A timeout or server error is now retried once and counted. A refusal is not retried.
- Names: 33 of 66 GRID roster names matched one gol.gg name. GRID rosters hold 11 to 17 people, so some may not be players. The probe now also counts the match rate for players who actually played.

PrizePicks lists no LoL offers now, so no forecast has been saved or graded. That acceptance step is open.

**Next:** first live LoL freeze and grade when PrizePicks lists LoL (GRID schedule starts Jan 15). The roadmap is unchanged.
