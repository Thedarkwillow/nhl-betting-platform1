# NBA official archived minute reconciliation — Dec 21, 2026

## Actual failure

[Ordinary role archive run 50874506057](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50874506057), 11:02 PT: 60 already archived games targeted; 59 `foul_player_identity` rejects, one missing archive, zero verified foul readbacks. Three official NBA final archive documents already in the public repository on current main were inspected counts-only: 63 of 64 appearing rows have fractional numeric minutes, which the existing parser converted to strings and then rejected. This establishes a parser defect but does not prove every production rejection has that cause.

## Scoped fix

[Coordination #1320](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1320) merged after all applicable CI. Accept actual finite nonnegative numeric minutes without rounding. Existing exact game, start clock, player and team identities, points/three-pointers and one-minute consistency tolerance unchanged. Nonfinite values, negative minutes, boolean/null, unsupported fractional strings and invalid MM:SS remain held. ESPN PF evidence stays labeled ESPN, independently reconciled to official NBA box identity/playing time/points; foul-drawn remains unsupported/null. No new source calls, frozen changes, promotion or production database writes.

Three local focused Node tests passed, including repeated strict invalid cases and archived readback fixture. Actual ordinary production archive readback and measured forward-valid coverage remain unverified. No calibrated score or improvement claim.

Separate new runtime evidence: [traditional readiness run 50879275185](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50879275185) completed actual counts-only analysis with 150 synthetic scopes per sport, no failure; 13 NBA/15 NHL/16 NFL events, zero verified original offers, no prospective freeze. Artifact 17472008300. Prior heap failure did not recur on this run. Current coverage still sparse: NBA shot-zone/position 0, NHL goalie/position 0, positive official injury/projected workload 0 all sports, NFL position 7. No acceptance of missing context or model qualification.
