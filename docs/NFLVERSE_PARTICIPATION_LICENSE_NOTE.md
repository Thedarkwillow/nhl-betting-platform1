# nflverse participation data: licence handling

- Source: nflverse `pbp_participation` releases. Per the nflreadr release notes, participation data from 2023 onward is provided by FTN Data via nflverse under CC-BY-SA 4.0 and must be credited to FTN Data via nflverse.
- Handling in this repository: the licensed dataset is downloaded to a temporary runner directory by `nfl-participation-snap-evaluation.yml`, aggregated, evaluated and discarded. It is never committed, uploaded as an artifact, or republished. `test/evaluate-nfl-snaps.test.cjs` fails if a participation data file is tracked.
- Published output: aggregate accuracy statistics only (MAE, RMSE, bias, sample counts) with the attribution string in `scripts/evaluate-nfl-snaps.cjs`. No per-player or per-play derived rows.
- Share-alike: any release of derived per-player or per-play rows would need to be offered under CC-BY-SA 4.0 and has NOT been authorised. Treat the aggregate metrics as outside that, but this is a licensing interpretation, not legal advice; confirm before widening publication.
- Keep separate from CC BY 4.0 nflverse stats already archived under `research/pickfinder-public-nfl-v1`.
- Pro Football Reference `snap_counts` are NOT used (Sports Reference data-use restrictions).
