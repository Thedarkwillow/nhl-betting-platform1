# Remaining context gaps (2026-12-26)

Lane: claude-models, at Willow's request (December 25, 21:54 PT: "Fix whats still missing"). Follows
`2026-12-26-v5-context-coverage.md`. V1-V4, archived predictions and qualification gates are unchanged.

| Gap | Cause found | Change |
|---|---|---|
| Lineups, injuries, book prices and NBA tracking from PropLine | A free historical call that the provider did not count returned an identical quota receipt. The guard read that as unverified and held every PropLine source for the rest of the UTC day (run 51868387664, hold set December 26 00:05 UTC) | An identical, consistent receipt means zero usage and continues. A receipt showing less usage, a changed reset, a broken total or a missing header still stops the day. The 1,000 daily limit, 100-call reserve and 900-call cap are unchanged |
| Book prices at scoring time | The regular collector cannot run in the capture windows and a quote expires after 30 minutes, so the 07:45 and 10:45 PT snapshots could never find one | The snapshot workflow makes one free collection just before its clock is fixed, with the same ledger, claims and window guard |
| Archived sportsbook quotes in live V5 | Used in evaluation, never passed to live scoring | One shared lookup (`scripts/v5-sportsbook-context.cjs`). The fitted weight is 0 today, so this is archived evidence until the weight is confirmed |
| NHL power-play workload | V5 had no player power-play factor, and most failed games were rejected because two NHL documents list a forward at different forward spots (C, L or R) | New factor `nhlPowerPlayWorkloadTrend` (weight 0 until validated). Forward spots are treated as compatible in both official comparisons; sweater number and full name must still match, and forward against defenseman is still rejected |
| NBA shot zones | Source-rights hold | Willow cleared the hold (December 25, 21:55 PT: "Its clear"). Packets are built from the ESPN games already retained and reconciled to the official box, with no source request |

The clearance is the owner's decision. No provider permission is on file, and the NBA terms noted under
RP-CURRENT-01-NBA-SOURCE-RIGHTS-16 restrict gambling-related use of statistics. www.nba.com and cdn.nba.com answered 403
to our runners, so the starting-position collector that needs them stays off; V5 has NBA positions from the partner board.

## Lineup pull close to game time

Willow asked for this on December 25, 22:02 PT. Two causes kept confirmed lineups out of V5:

- PropLine lineups were collected after each near-game rescore and used only by the separate role research model, so the
  rescore itself never saw them.
- NBA teams file starters 30 minutes before tip-off and rows lock 15 minutes before. Runs at arbitrary times usually miss
  that gap.

`near-game-lineup-pull.yml` now follows each context-hold run, waits until 24 minutes before the next start time (NFL also
85 minutes, after the 90-minute inactives), collects lineups and injuries once within the same free quota ledger, and
rescores the games about to start. `src/near-game-lineup-evidence.cjs` merges confirmed scratches, reported outs, starters
and starting goalies into each offer's held availability check by exact IDs, for every near-game rescore. It can add an
absence but never clears an existing out; conflicts and expected lineups change nothing. Starter and opposing-goalie
status is archived as evidence and has no fitted weight. Morning forecasts are not modified.

## Limits that remain

- The December 26 UTC hold is already recorded and is not reset. PropLine can resume at 16:00 PT on December 26, so the
  first snapshot with those prices is December 27, 07:45 PT.
- Confirmed lineups and starting goalies are published near game time. They can reach the near-game rescore and role
  runs, not a morning forecast. No starter is ever inferred.
- NBA tracking grows by at most eight games a day within the free quota.

## Acceptance

1. The shot-zone run after merge reports new verified games with zero source requests.
2. The first PropLine run after 16:00 PT on December 26 completes without a quota hold.
3. A snapshot reports `sportsbookLayer`, `nhlPowerPlayWorkloadTrend` and retained PropLine slots above zero.
4. The next special-teams run shows fewer `nhl_pp_sweater_name_identity_position` failures.
5. A live near-game pull after 16:00 PT on December 26 archives rows with `lineup.teamConfirmed` above zero.
