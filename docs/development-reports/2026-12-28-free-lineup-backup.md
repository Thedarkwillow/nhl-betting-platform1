# Free lineup backup and NHL starting goalies (December 28, 2026)

Owner requests: "How can maybe make a pull close tp game time so we have those" and, on not depending on PropLine, "we need a replacement". PropLine stays the first source; the free feeds are the backup. V5 near-game rescore and the restricted context holds only. Frozen V1–V4, weights and qualification rules are unchanged.

## Near-game pull so far

PropLine restarted on December 26 at 16:00 PT. The 16:36 PT pull (24 minutes before the start) had both teams confirmed on 600 of 600 rescored props. Before the restart, that day's pulls had no lineup at all, which is the gap the backup fills. No pull in the logs had a confirmed goalie.

On December 28 no pull ran after 07:41 PT: each one starts after a "Pregame context holds" run, and those ran out of memory. #1690 (another thread) repairs that.

## Backup sources

| Sport | Source | Used only when |
| --- | --- | --- |
| NHL dressed players, scratches | NHL game feed (`play-by-play`, `right-rail`) | the team lists exactly 20 players with 2 goalies; before that the feed lists the full roster |
| NHL starting goalie | ESPN scoreboard | ESPN marks the goalie Confirmed and the name matches one rostered goalie |
| NBA starting five | ESPN event roster | exactly five starters are marked and all match the roster |

`scripts/collect-free-lineups.cjs` stores every read, also an empty one, so a withdrawn lineup is not revived. Its rows are used only for a team PropLine does not confirm. Exact game, team and player identity; a denied source is not asked again in that run. The NBA injury report is already read by the context holds.

## Prices near the start

The same job reads SportsGameOdds prices for games starting within 30 minutes, at most 20 games, and only while the month's use is at or below an even daily pace. The document shape is unchanged. They are observed after the frozen offers, so V5's price layer does not use them; they are a closing price for later comparison.

## NHL starting-goalie history

The context holds showed `NHLGoalieStarts: unavailable` since about December 20: the NHL stats API refuses game-level queries. The start probability therefore had no history. `scripts/nhl-goalie-starts-archive.cjs` rebuilds it from official final boxscores, once per game, in the overnight job. The holds accept only a complete read from the last two days.

## NFL inactives

The context holds found 0 NFL.com inactives articles on Sunday, December 27. NFL.com now writes full addresses in its links and the reader only accepted relative ones. With both accepted, a read-only test (run 52425664333) read the four current articles: 13 inactives for Monday's game, 105 for Sunday, 26 for Saturday and 37 for Christmas Day.

## What the feeds showed before a start

Read-only run 52423710849 on December 28: the NHL feed listed 40 players (20 a team) with scratches in games under way, and 46 (the full rosters) 65 minutes before a start, so the exact-20 rule separates the two. ESPN marked goalies Confirmed or Expected before the start. ESPN marked exactly five NBA starters in games under way and none 35 minutes before a start.

Watched every two minutes before the 6:00 PM PT Suns–Warriors and 6:30 PM PT Canucks–Kings games (run 52425020756):

- **NBA:** no starters 25 minutes before, all ten 23 minutes before. The pull moves from 24 to 22 minutes. A pull and rescore took at most 249 seconds in 28 earlier runs, so rows still clear the 15-minute rule.
- **NHL:** one scratch was filed 24 minutes before; neither team had filed all 20 by 14 minutes before. A full NHL lineup will therefore usually arrive too late, but filed scratches and the ESPN goalie are in time. Single scratches are now used without calling the lineup confirmed.

This is one game per sport, not a rule for every arena.

## NBA name matching repaired

The first live NBA pull (19:08 PT, run 52434226783) had both teams confirmed on all 194 props, from PropLine. The backup matched nobody: ESPN's game roster gives short names, and the matcher needs full ones. It now takes full names from ESPN's team roster by athlete ID. A read-only run of the same code on all four of the day's games (run 52440900774) matched five starters for 8 of 8 teams; without the fix it matched 0 of 8.

## First live results after #1694

- 18:06 PT pull (run 52428896165): the backup supplied the only confirmed goalie, on 21 of 35 rescored props. No earlier pull had one.
- Goalie history: 611 games, 1,222 starts, complete (run 52427548337). The next context run used it: top pick right in 64.6% of 1,022 back-tested starts.
- NFL inactives: 4 articles, 30 teams, 181 players.

## Acceptance

- [x] First main run stores the goalie history, and the next context run shows `NHLGoalieStarts` archived.
- [ ] A live near-game pull logs `backup.confirmedTeams` above 0 (goalies: done).
- [x] Near-game pulls run again after #1690.
