# Independent morning preflight and local court/ice histories

The existing zero-credit metadata job now also calculates the number of remaining 6 AM and 9 AM Pacific slots before the **reported** quota reset. It separates request and credit plans, lists freshness and empty/ambiguous status for each of the eight sports and titles, and compares estimated recurring NBA/NHL/NFL compact pagination with the reported balance and reserve. The page size is an estimate, not proof that the endpoint allows that size. The job makes no additional provider calls, performs no raw offer reads, does not write an offer archive, and never turns on the collector. Existing timing is unchanged. Add separately confirmed active-esports scope and entitlement before any scheduled collection. An empty metadata board is not evidence of offseason.

To prepare a local NBA or NHL player history from official archived final data already retained by the project, run from a Git checkout:

```sh
node scripts/export-local-court-ice-history.cjs NBA points OFFICIAL_ID /absolute/private-path/nba-history.json
node scripts/export-local-court-ice-history.cjs NHL sog OFFICIAL_ID /absolute/private-path/nhl-history.json
```

The exporter uses the regular-season research gate, exact player and market, and retained Git archive clock and digest. Output must be a new file outside the checkout and may be imported into the existing browser-only Research Desk. The program labels players by official ID, leaves venue unknown, and includes appeared rows only. The exporter does not create a redistributable feed. The permitted nflverse built-ins are unchanged. Esports individual data availability and redistribution must be tracked title by title, not inferred from aggregate counts.

Both capability areas are partial. Current sourced game-day status, fresh exact opposite prices, genuine scheduled raw-offer receipts and pregame frozen-grade cohorts require independent verified records. Existing paper calculations and provider-separated alerts are not changed by this sprint.
