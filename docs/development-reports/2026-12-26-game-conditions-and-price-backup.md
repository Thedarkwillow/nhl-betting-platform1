# Game conditions, free price backup and checks after games (December 26, 2026)

Owner requests: "Add all also why are we waiting on propline until 4 we need a replacement" and "We should have prop Nexus track injuries after game as well". V5 only. Frozen V1–V4 inputs, predictions and qualification rules are unchanged, and every new factor keeps weight 0 until it is validated.

## Inputs

| Input | Source (free) | Rule |
| --- | --- | --- |
| Rest and schedule, travel | official finals and archived schedule | effect measured over all players of the sport, only from finals known by the offer; a long gap gives no answer |
| Teammates out | archived pregame injury reports | share of the regulars' minutes missing (NBA, NHL) |
| Short last game | official finals | under 55% of the player's usual minutes; never labelled an injury |
| Spread and total | ESPN; nflverse for NFL history | home-team spread, dropped when the favorite flag contradicts it |
| Weather | archived NWS forecasts; nflverse for NFL history | NFL wind, freezing, indoor |
| Referees | ESPN and nflverse for past games, official.nba.com for today's NBA crews | NBA crews are posted at about 6 AM PT; no free source of NHL or NFL crews before the game has been confirmed |
| Line movement | early-line archive | first line seen by the watcher; offers it did not see open have no movement |

Effects use at least 150 player games over 10 games (officials 80 over 5) and shrink toward no effect.

## PropLine and its backup

PropLine's free daily quota resets at 16:00 PT. A bug, fixed in #1604, had recorded the December 25 quota as used up, and the hold lasts until the reset. `scripts/sportsbook-backup-prices.cjs` reads SportsGameOdds' free plan (2,500 objects a month; one game is one object) at the existing pre-capture runs, at most 45 games a run and 2,400 a month. It stops if the account is not on the free plan. A read-only test (run 51924705346) returned NBA, NHL and NFL player props from five to six sportsbooks. It does not replace lineups.

## After games

`overnight-v5-context.yml` reads the existing injury reports and news between 19:10 and 03:10 PT; the pregame runs end at 18:50 PT. A report that a player left a game and did not return is stored as questionable, not out. Before this, "will not return" was read as a clearance because it contains "return", and "won't play" was never recognized.

## Acceptance

- [ ] First run on main archives injuries, upcoming facts, finished games and backup prices.
- [ ] Read-only coverage measurement on current props.
- [ ] The 05:35 PT pre-capture run stores backup prices and facts.
- [ ] The next 07:45 PT snapshot log shows `known` conditions per sport.

## Independent ChatGPT review (2026-12-26)

Original targeted tests passed; three new regressions reproduced invalid missing/ambiguous kickoff clocks, repeated scoreboard access after explicit denial, and incorrect game matching by home team alone. Fixed and reran both targeted suites: 13/13 pass. Schedule parsing uses America/New_York and rejects ambiguous or missing times, source denials stop the affected source, and evidence binding requires the exact canonical opponent pair and game clock. No external source requests, frozen-model edits, weight activation, or production qualification occurred during this review.
