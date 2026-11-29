# Game day and local offer timelines

The Research Desk automatically queries ESPN's public scoreboard for the chosen NBA, NHL or NFL Pacific slate. Selecting an upcoming event automatically checks its exact matchup injury summary. The browser makes these public requests only when opening or changing the view, with five-minute in-tab caching. No secret, paid endpoint, or raw archive is involved. ESPN reports are identified as such. A report without a usable timestamp stays unverified, and absence does not confirm participation, inactives, starters, or medical clearance. Esports event and roster automation is not connected.

The line timeline accepts authorized observations you already have. It keeps the file in the browser tab and neither uploads nor persists it.

```json
{
  "kind": "independent_local_line_history_v1",
  "rows": [{
    "platform": "PrizePicks",
    "source": "Independent example",
    "sport": "NBA",
    "eventId": "event-123",
    "offerId": "offer-456",
    "playerId": "player-789",
    "player": "Synthetic example",
    "market": "Points",
    "period": "Full game",
    "variant": "Standard",
    "side": "Higher",
    "startAt": "2026-11-29T22:00:00Z",
    "observedAt": "2026-11-29T17:00:00Z",
    "line": 22.5
  }]
}
```

Use exact independent source, platform, player, event, offer, fully qualified market/period, variant, side, and event start. For esports, include the exact map or mode scope in the period. Add successive observations as separate rows with the original UTC clocks. Another source, new offer ID, changed side, or altered event start opens a separate series. Maximum 3,000 rows and 2 MB. The last observed value is not an official close. Missing observations never establish removal. No payouts, health/availability verification, or betting eligibility are inferred.

Automated line capture is separate. Do not use missing exact offers, quota-only checks, unverified raw retention, or copied vendor bulk lines to fabricate opening/closing receipts. Historical aggregate movement already on the site remains separate.
