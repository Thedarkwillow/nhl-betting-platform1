# Historical role and workload backfill

Run the source-native backfill from an ordinary repository checkout. No paid feed, key, or private checkout is needed.

```sh
python3 scripts/backfill-independent-positions.py nhl --limit 16 --output /absolute/path/outside/repo/nhl-roles.json
python3 scripts/backfill-independent-positions.py nfl --output /absolute/path/outside/repo/nfl-roles.json
```

The NHL path joins completed Gamecenter boxes to digest-checked retained results on exact game ID, start clock, teams, player ID, shots and listed game position. Markets are retained individually only where values agree. The NFL path requires an unambiguous PFR-to-GSIS crosswalk, exact season/week/game/player/teams/start, and an agreeing position in the pinned, independently reconciled nflverse position packet. Snaps are PFR via nflverse, not routes, not current availability, and not a pregame workload forecast.

By default only counts are emitted. Optional row files are created exclusively outside the checkout and are shaped for the shared research matchup scorer. They supply historical role evidence, not an upcoming target's verified role. A local row file's clock is the actual collection time for this backfill. Do not backdate it, claim what the scorer knew at a prior kickoff, or use a generated file as independent proof of a real freeze. Keep restricted rows out of public Git, and require trusted durable readback before prospective use.
