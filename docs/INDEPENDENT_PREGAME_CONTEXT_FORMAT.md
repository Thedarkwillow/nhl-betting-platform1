# Local matchup and pregame context

Open a player history first, then select an opponent or a matching pregame event. The matchup table compares that opponent to other known opponents using the same player, market, period, line, side, season, venue, and archival cutoff. Unknown opponents are excluded from the comparator. Pushes do not enter the hit-rate denominator. This is a player split, not an opponent ranking or projected probability.

The optional context file is read only within the browser tab. No upload, persistence, provider call, or source authenticity claim is made. Supply the exact event, player ID and stat scope. For esports include the same segment kind, exact map/mode label, and event-local segment ID rules as the player history format. COD map rows include both map and mode. Frozen NFL matching also requires a unique exact team, opponent, and kickoff match.

```json
{
  "kind": "independent_local_pregame_context_v1",
  "rows": [{
    "sport": "NBA",
    "playerId": "example-42",
    "eventId": "example-123",
    "market": "Points",
    "period": "Full game",
    "team": "Example A",
    "opponent": "Example B",
    "startAt": "2026-11-30T01:00:00Z",
    "facts": [{
      "key": "minutes",
      "value": "31",
      "source": "Synthetic example — replace with your permitted independent source",
      "observedAt": "2026-11-29T21:00:00Z",
      "availableAt": "2026-11-29T21:05:00Z"
    }]
  }]
}
```

Supported keys:

| Sport | Keys |
| --- | --- |
| NBA | availability, minutes, rotation, defense |
| NHL | availability, line, powerPlay, goalie, shotOpportunity |
| NFL | availability, routes, snaps, targets, kicking, opponentTendency |
| CS2, Valorant, Dota 2, LoL, COD | roster, mapMode, role |

Game-day role labels use a six-hour freshness window. Slower matchup/workload inputs use 24 hours. These are display windows, not guarantees of injury clearance or player activity. Missing, stale and late values are withheld, not assumed to be active or zero. The actual game start and as-of clock are separate, and evidence first available at or after an original freeze never enters the frozen view.

No automated team reports, verified offer/payout feed, projection changes or model promotion are part of this local tool. Use independent sources you have permission to use.
