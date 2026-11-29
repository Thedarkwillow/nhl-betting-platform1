# Compatible opponent history

This is research coverage, not a forecast or a board receipt. The workflow uploads only an aggregate opponent, role and market matrix. Player rows stay outside the checkout and are not uploaded. No paid or retired provider is called.

- NHL samples up to 96 retained regular-season finals with a balance across both clubs, optionally prioritizing one exact opponent abbreviation. It matches the prior archived event and start to the NHL Gamecenter box and cross-checks player, listed position, team, opponent, side and results against the NHL's skater summary and realtime reports. These surfaces share the NHL as publisher. Positive ice time is required. A disagreement with an archived player metric excludes that metric. C/L/R/D are listed positions, not line or power-play assignments.
- NFL combines pinned nflverse regular-season result archives for 2024–2026 with nflverse weekly positions and Pro Football Reference snaps via nflverse. The PFR-to-GSIS crosswalk must be unique. Event, kickoff, team, opponent, season/week and role must agree. Positive offensive or kicker special-teams participation is required. Position-appropriate stats include passing, rushing, receiving and kicking. Kicking points are three per field goal made and one per extra point made. Negative yardage values remain unsupported by the current generalized matchup scorer and are excluded from this research view. Snaps are not routes.
- H2H counts unique player, opponent, market and period scopes with at least three distinct appearances. Defense coverage requires five opponent games and 20 other games with a positive comparison. The aggregate report conservatively proves whether those requirements still hold after removing any one player. It does not verify the role of a particular upcoming player or fill an unobserved role/market.

```sh
python3 scripts/backfill-independent-positions.py nhl --expanded --limit 96 --output /absolute/outside/nhl-roles.json
python3 scripts/backfill-independent-positions.py nfl --multi-season --output /absolute/outside/nfl-roles.json
python3 scripts/report-compatible-opponent-history.py /absolute/outside/nhl-roles.json /absolute/outside/nfl-roles.json
node scripts/independent-matchup-inputs.cjs target.json /absolute/outside/result.json /absolute/outside/nfl-roles.json
```

Optional `--opponent BOS` prioritizes that exact NHL abbreviation. The final command expects a caller-verified `target` and original `asOf` clock, along with any `rows` already present. Use the exact event ID, player ID, teams, market, scope and separately sourced role in the target. Passing the local bundle is not proof that the target evidence or offer is valid. Collector clocks are real first-observation clocks and cannot be backdated to make a prior forecast eligible.

Remaining acceptance for a prospective prediction includes an original platform offer ID, side, exact line, capture time and payout terms, a confirmed upcoming role and availability tied to the same event, a separately sourced timestamped workload estimate, and independent prices at the exact threshold if used for comparison. Esports also need a native player, opponent, segment, and mode association. NBA listed historical roles and title-level esports role compatibility remain separate from the NHL/NFL coverage. Commit forecasts before the cutoff and grade from independent finals without revising them. None of these gates are satisfied by an aggregate historical report.
