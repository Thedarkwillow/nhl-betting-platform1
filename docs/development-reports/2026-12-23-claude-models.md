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
