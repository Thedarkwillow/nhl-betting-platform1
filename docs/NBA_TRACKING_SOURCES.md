# NBA player tracking: source research (2026-12-09)

Status: **blocked** — no authorized, reachable source of actual tracking observations yet. Nothing in the platform labels a box-score or play-by-play proxy as tracking.

| Category | Official publisher | Reachable from our runners | Rights for our use | Status |
|---|---|---|---|---|
| Potential assists, passes, assist points created | NBA.com Stats (Second Spectrum optical tracking), player tracking "Passing" | Not verified; `cdn.nba.com` returned HTTP 403 to the 2026-12-09 04:20 identity refresh, and stats endpoints commonly refuse cloud runners | NBA.com terms of use govern automated collection and reuse; owner review required | Blocked |
| Touches, time of possession, elbow/post/paint touches | NBA.com Stats "Possessions" and location touches | As above | As above | Blocked |
| Drives | NBA.com Stats "Drives" | As above | As above | Blocked |
| Catch-and-shoot, pull-up | NBA.com Stats "Catch & Shoot", "Pull Up" | As above | As above | Blocked |
| Contested / uncontested shots, defender distance | NBA.com Stats shot dashboards (closest defender) | As above | As above | Blocked |
| Rebound chances (contested/uncontested) | NBA.com Stats "Rebounding" tracking | As above | As above | Blocked |
| Speed and distance | NBA.com Stats "Speed & Distance" | As above | As above | Blocked |

Considered and **not used**:

- Third-party repositories that republish CSVs pulled from NBA.com tracking endpoints (season aggregates). Their redistribution rights are not established, and they are not per-game, so they cannot be used for pregame features without leakage review.
- The existing restricted BDL archive: it holds no tracking categories, and no further BDL requests are made.
- STRATZ, PickFinder: not applicable or retired.

Available now, **labelled as derived proxies, never as tracking**:

- From the reconciled ESPN/official box archive (RP-NBA-ESPN-HISTORY-92): usage, possessions, pace, true shooting, effective FG (derived); ESPN coordinate shot zones (observed coordinates, verified frame).
- From verified play-by-play (future work): substitution-based lineups, on/off minutes, assisted vs unassisted makes. These describe events, not optical tracking.

Next steps that need the owner: confirm whether NBA.com Stats tracking pages may be collected for research under their terms, and from which network (our runners are refused). Until then the tracking family stays missing in feature coverage reports.
