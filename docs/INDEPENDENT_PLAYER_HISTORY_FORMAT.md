# Player game-log research file

Use an independent game log you have permission to use. This client-side calculator does not verify source rights or official results. It does not upload or persist files and never connects to PickFinder or an operator.

```json
{
  "kind": "independent_local_player_game_log_v1",
  "source": "Your independent source name",
  "rows": [{
    "sport": "NBA",
    "playerId": "example-42",
    "player": "Synthetic example",
    "market": "Points",
    "period": "Full game",
    "eventId": "example-1",
    "season": "2026",
    "opponent": "Example team",
    "venue": "home",
    "eventAt": "2026-11-01T20:00:00Z",
    "finalAt": "2026-11-01T23:00:00Z",
    "status": "played",
    "value": 24
  }]
}
```

Sports: NBA, NHL, NFL, CS2, VALORANT, DOTA2, LOL and COD. Venue: home, away, neutral or unknown. Use played with a finite numeric value, or dnp / missing with null. Both clocks must be explicit UTC. Provide finalAt for the final timestamp, or availableAt for a known result-availability timestamp if final time is unavailable, not both. Never substitute kickoff for either timestamp. The built-in source uses its archive observation as its known availability clock. Exact player ID, market, period and event may appear only once within a sport. The tool does not fuse full-game and period records.

L5/L10/L15/L20 use the most recent 5/10/15/20 matching records and are not filled out with zeroes. Displayed hit rate uses hits divided by hits plus misses. A push, DNP or missing record is shown separately and ends a streak. This is historical arithmetic, not a projected probability or verified operator grade. Dates on the page use Pacific time. Maximum file size: 2 MB with no more than 5,000 rows.

## Esports scope

Each esports row needs a `segment` object. For maps or modes, give `kind` as `map` or `mode`, the exact independent source segment ID in `id`, and its source map or mode label in `name`. For a series give `kind: "series"` and its explicit source segment ID, with no `name`. Do not infer an operator map number or use a series total as a map result. Use a different segment ID for each map/mode occurrence inside one event. The period and segment kind/name together determine comparability. COD map rows must also give the exact source mode in `segment.mode`, so a map played in two modes never shares a sample. A mode-only or series row uses its own distinct kind.

The mean and difference from the selected line use played values only and display the played sample size. The frozen NFL view excludes evidence first available at or after the freeze clock. Local import is supported for all eight sports/titles, but does not supply a built-in feed or verify a current offer.
