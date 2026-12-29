# Can we beat the payouts by comparing prices? (2026-12-29)

Task: PRICE-EDGE, requested by Willow on December 26. Research only. No gate, frozen model, forecast or live delivery changed.

## Answer

**Not yet.** None of the four ideas beats the 54.3% break-even rate on December 5-28 games. What we learned:

- PrizePicks and Underdog lines already match the sportsbooks closely at 6 and 9 AM.
- Picks that the line later moves toward win far more often, so closing-line value is a useful early signal.
- Our models do get ahead of line moves when a prop first drops, but by 0.5 to 2.5 points. About 4.3 are needed.

Break-even is 54.3% (5-pick PrizePicks Flex) from `2026-12-26-sellable-hit-rate-plan.md`. Intervals are 95% and resample whole
slates. Thresholds were fixed before any result was read.

## 1. Sportsbook check

The scanner takes each book's line and price, removes its margin, and works out the chance at the DFS line. It uses the median
of at least two books read in the four hours before the forecast.

| Group | Picks | Predicted | Hit | Hit times payout |
|---|---|---|---|---|
| Worth 54.3% or more | 95 | 56.4% | 55.8% (36.8-63.0) | 56.3% (37.1-63.7) |
| **Worth 56% or more (the flag)** | 36 | 59.6% | 44.4% (31.3-50.0) | 45.1% (31.6-50.9) |
| Book line differs from the DFS Standard line, take the book's side | 798 | 52.4% | 49.9% (42.6-53.5) | 49.9% |

- Only 95 props in more than three weeks were priced above break-even, and the biggest disagreements did worst. That
  suggests stale or mismatched prices more than real edges.
- The conversion itself works on Goblins: offers priced at 56%, 65%, 75% and 82% went Higher 55%, 65%, 75% and 81% of the time.
  Demons went Higher 2 to 4 points less often than priced. So this can **price** a Goblin even though it does not beat a payout.
- These are US retail books. No sharp book such as Pinnacle is among the books we collect.

### Props the sportsbooks don't have

83% of full-game offers had fewer than two books. They are labelled "no book check" and never mixed with the table above.

| Check | Picks | Hit | Hit times payout |
|---|---|---|---|
| The other DFS platform's line and multiplier, worth 56% or more | 176 | 54.5% (51.4-58.4) | 54.9% (51.8-58.8) |
| Our baseline model alone, worth 56% or more | 14,457 | 49.8% (48.2-51.2) | 49.7% (48.2-51.1) |
| Both agree | 61 | 54.1% (44.6-67.4) | 54.2% (44.6-67.5) |

The cross-platform check is the best of these and is still not proven. The model alone should not be used as a check.

## 2. Line shopping

Both sides of each matched prop are counted, so about 50% is the starting point. Only the difference matters.

| Group | Pick sides | PrizePicks only | Underdog only | Best of the two |
|---|---|---|---|---|
| All matched props | 8,945 | 50.1% | 49.7% | 50.5% |
| Standard lines differ | 764 | 50.0% | 50.0% | **51.3%** (50.8-52.0) |

Shopping is a small, reliable gain: 1.3 points when the Standard lines differ, about half a point overall. It helps a good pick and
does not turn a coin flip into a winner. An entry must stay on one platform, so not every gain can be used in the same entry.

## 3. Closing-line value

Each frozen pick is compared with the platform's main line on the last board before the game (237,666 measurements over all
models).

| V1 picks, Standard | Picks | Line moved toward / against | Average gain | Hit | Hit when toward / against |
|---|---|---|---|---|---|
| PrizePicks NBA, when the prop drops | 5,319 | 34% / 16% | +1.5 points | 51.1% (49.1-52.5) | 58.7% / 43.5% |
| Same, strong leans | 1,726 | 42% / 14% | +2.4 points | 52.1% (47.9-56.3) | 59.0% / 38.1% |
| PrizePicks NBA, morning | 4,285 | 24% / 15% | +0.6 points | 49.5% (47.2-51.8) | 55.7% / 38.7% |
| PrizePicks NFL, when the prop drops | 457 | 39% / 23% | +0.9 points | 56.6% (55.4-61.9) | 61.6% / 45.3% |
| PrizePicks NHL, when the prop drops | 464 | 4% / 0% | +0.5 points | 54.5% (51.3-57.3) | too few moves |

- **Speed matters.** The same model gains more than twice as much at the drop as in the morning.
- The NFL and NHL rows look best, but come from 8 and 12 slates and were noticed among many. The NHL opening-line rule fixed on
  December 26 is the fair test.
- V4 and V5 gain less than V1 on morning NBA lines (+0.35 and +0.33 points).
- 49,490 measurements have no close because the line was gone by game time. They are left out, which can flatter or hurt the result.
- Sportsbook closing prices do not exist yet. The near-game SportsGameOdds read in PR 1694 will supply them, and the daily run
  picks them up by itself (`bookClosing`).

## 4. Which markets move least

Share of opening main lines that had moved by game time:

| Moves least | | Moves most | |
|---|---|---|---|
| Underdog NHL | 1.8% | Underdog NFL | 62.4% |
| PrizePicks NHL | 9.7% | PrizePicks NFL | 42.3% |
| PrizePicks CS2 | 14.4% | PrizePicks NBA | 40.6% |
| PrizePicks Valorant | 20.1% | Underdog NBA | 37.0% |
| PrizePicks Dota 2 | 27.1% | | |

In NBA, threes made, steals, blocks and turnovers almost never move (0 to 4%). Points, points-based combined stats and fantasy
score move most (54 to 63% on PrizePicks), and about one in six points-based combined lines moves within an hour. A line that rarely moves gives more time to act. It does not prove the line is wrong.
LoL and Call of Duty have too few openings to report.

## What this means for the plan

1. Put the effort into drop-time picks in slow markets, NHL first. The early-line lane owns this.
2. Use the sportsbook check to **reject** bad prices and to price Goblins, not to create picks.
3. Watch closing-line value weekly. A model that gains less than about 4 points is not ready, whatever its short-run hit rate.

## Running it

`price-edge.yml` runs daily at 19:40 UTC and keeps one restricted report and one file of flags on games not yet started
(`morning/price-edge-v1/<date>/`). Neither is overwritten. Logs hold counts and rates only. Evidence:
[run 52425546184](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52425546184) and, for games through December 25,
[run 51927044977](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51927044977).

Known limits: archived PropLine prices gave no usable rows at any of 184 forecast times, so the check rests on The Odds API and
SportsGameOdds. Underdog multipliers that change without a line change are not in the line history.
