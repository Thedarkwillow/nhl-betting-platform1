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

Read-only run 52423710849 on December 28: the NHL feed listed 40 players (20 a team) with scratches in games under way, and 46 (the full rosters) 65 minutes before a start, so the exact-20 rule separates the two. ESPN marked goalies Confirmed or Expected before the start. ESPN marked exactly five NBA starters in games under way and none 35 minutes before a start; whether they appear by 24 minutes before is still to be seen live.

## Acceptance

- [ ] First main run stores the goalie history, and the next context run shows `NHLGoalieStarts` archived.
- [ ] A live near-game pull logs `backup.confirmedTeams` and goalies above 0.
- [ ] Near-game pulls run again after #1690.
