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

## V1–V5 on identical offers in the qualification report

Handoff `cg-20261221-v1-v5-paired-profile-fit` asked for `src/v1-v5-paired-research.cjs` (#1351) to be used by the qualification report. `data/model-qualification.json` now gets a `v1V5PairedResearch` section built from the snapshots and grades the report already loads, so there is no extra archive read.

- Only original pregame snapshots enter. Near-game V5 rescores are left out.
- It is research only. Slices, gates and qualification are unchanged.
- A synthetic audit of production size (31 snapshots, 263,500 rows) held about 600 MB. The section therefore runs only with 1.2 GB of heap free. Otherwise it reports `skipped_insufficient_heap`, and the qualification report still publishes.

Acceptance is open: the next production report must show `status: complete`.

## Prior-profile factor research in the qualification report

The reader from #1357 now runs in the same report as `v5PriorProfileResearch`. It reuses the loaded snapshots and grades and reads only the restricted feature sidecars, from Dec 21 on, with a cap of 2,000 reads. It uses the same heap guard, and hitting the cap publishes no results. It never sets a production weight. Until sidecars are captured before games it should report `no_verified_feature_rows`.

The last report job took 53 of its 60 minutes ([run 50948669895](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50948669895)). ChatGPT claims that workflow file, so handoff `cm-2026-12-22-paper-grade-job-limit` asks for more time.
