# Actual per-position source bridge — December 20 2026

The three public nflverse files were read directly twice at 21:53 UTC, HTTP 200, and parsed using the exact source adapters. Actual observed counts (not test fixtures):

| File | Bytes | SHA256 | Parsed |
|---|---:|---|---:|
| nflverse/nfldata games.csv | 2196106 | 00dbc5be88e07d9dcf079aedf0cabe734f000d79cf2b86477658d5f6308999f8 | 1306 completed starting-QB game pairs |
| nflverse-data players.csv | 7702187 | 7c442c83dde6d10102d07dd4ec154b90a73ea95a9d542958f2626ba842ffc0d2 | 17438 exact PFR-GSIS crosswalk ids |
| nflverse-data snap_counts_2026.csv | 1775000 | 73a1b03ecb414488c2b8890c64c57a5e51d2cbe677b9c33777d3d78d16f27814 | 19590 player-game snap rows |

Source role categories: C CB DB DE DL DT FB G HB K LB LS NT OL P QB RB S T TE WR. Counts are historical source input, not production prediction output. Source attribution: Pro Football Reference via nflverse, https://nflreadr.nflverse.com/articles/dictionary_snap_counts.html ; nflverse CC BY 4.0, https://github.com/nflverse ; NFL starting-QB schedule https://github.com/nflverse/nfldata/blob/master/data/games.csv.

Public-source NFL starting-QB, news role and snap intake are event-driven, outside protected capture, and connect digest-checked immutable receipts to existing role challenger. Current role changes are scored only on actual historical same-QB/observed snap cohorts. Missing historical rows are not absences. Current snap-related factors remain development-only and participation is not inferred.

PropLine lineup API supports NBA starters/bench/inactive, NFL starters/bench/inactive and NHL dressed roster/starting goalie/scratches: https://prop-line.com/docs#starting-lineups. An existing free account key must be installed via authorized GitHub Actions secret configuration, not pasted in chat or committed. Owner confirmed the key is not configured. A timestamped operator dashboard quota observation authorizes the first free request; only verified response headers and immutable claim/receipt chain authorize subsequent requests during the same UTC day. Daily reset / 100-request reserve fail closed. No paid endpoint, no synthetic quota, no assumed participation, no forecast publication. A missing key or quota does not suppress other public sources. Genuine live PropLine data acceptance and model delta measurements remain incomplete until the credential and actual provider receipts exist.

NHL PP1/PP2 assignment is NOT provided by PropLine lineup endpoint and cannot be inferred from total TOI. A separate authorized and verified actual unit assignment source and PP-specific exposure model remains outstanding. No completed roadmap checkbox.
