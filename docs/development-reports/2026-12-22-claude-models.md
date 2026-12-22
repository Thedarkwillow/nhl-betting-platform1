# 2026-12-22 — Claude Models scheduled run

## NFL kickoff weather: unmapped venues

Runs [50789301489](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50789301489), [50792644264](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50792644264) and [50906824091](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50906824091) failed with `outdoor_forecast_unverified`. All three report `unmappedVenue: 1`; the only outdoor game left in their window was NE at KC on Dec 21.

The collector needs an exact stadium ID and name match in the reviewed registry. Two 2026 schedule names were missing:

| ID | Schedule name | Reason |
| --- | --- | --- |
| KAN00 | GEHA Field at Arrowhead Stadium | The club dropped "GEHA Field" for 2026, but nflverse still uses it. Same building and coordinates. |
| BUF00 | Highmark Stadium | New stadium for 2026, no entry. Two location sources agree within about 10 m. |

Both were added. The older Buffalo name (New Era Field) stays unmapped because that building is at a different location. After the change, every remaining 2026 outdoor game in the schedule maps to one venue. Two already-played international games (London, Mexico City) remain unmapped.

Nothing is backfilled for games already played. No model, frozen file or gate changed.

Acceptance is open: a scheduled run with an outdoor game must report `unmappedVenue: 0` and `weather_packet_readback_verified`.

## Goblin tier report

ChatGPT handed the tier paths back in #1347. The last failed run, [50896767986](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50896767986), stopped while loading NFL play-by-play. Fix #1329 merged after that run started and has not yet had a production run. [Run 50961631283](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50961631283) was dispatched on main to test it. The published report is still dated Dec 10 until that run completes.
