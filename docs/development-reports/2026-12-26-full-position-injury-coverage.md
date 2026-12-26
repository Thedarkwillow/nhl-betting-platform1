# Position defense and injury checks for every prop (2026-12-26)

Lane: claude-models, at Willow's request (December 25, 22:51 PT: "Why aren't defense vs position 100% and injur check").
V1-V4, archived predictions and qualification gates are unchanged. New factors have weight 0 until validated.

## What blocked the missing props

| Input | Cause | Change |
|---|---|---|
| Injury check | Held decisions exist only for frozen Standard offers, so players with only Goblin, Demon, alternate or newly posted props had none | `scripts/v5-player-availability.cjs` reads the injury reports already archived by the context-hold runs for any offer, by exact roster identity. Used by the snapshot and the early-line V5 when no held decision exists. It applies only the ruled-out abstention, not the absence layers |
| NBA position | The partner board lists some players at two groups ("G-F") or not at all | The archived team roster position is used where the main source gives no single one |
| NFL kickers | Not in the weekly position files | Same roster fallback |
| NFL carries, targets, attempts, kicking points | The factor compares production per opportunity, which these markets lack | New factor `positionGameDefense`: whole-game production the opponent allows to the position group, against the league |
| Short measured history | The per-opportunity factor needs eight measured games on the current team | `positionGameDefense` needs five prior games |
| NHL defensemen | Committed finals mostly hold forwards for goals, points, shots and blocks | The archived daily official box-score packet supplies what each defense allowed. It is never used as a player's own history, and the frozen models do not read it |

An official NBA injury report applies only to games on its own Eastern date. Reports older than 12 hours, ambiguous names
and team mismatches are not counted as checks. "Not listed" means the report does not name the player, not that the player
is confirmed active.

## Read-only measurement (run 51913995852, 24,311 open props, December 25, 23:18 PT)

| | NBA | NHL | NFL |
|---|---|---|---|
| Position defense (either factor) | 3,938 of 3,938 | 6,382 of 6,382 | 13,949 of 13,991 |
| Injury report read | 3,938 of 3,938 | 6,346 of 6,382 | 13,926 of 13,991 |

The 42 NFL props left are three receivers' rushing yards and one fullback: opponents have too few games against that role.

## Acceptance

The December 26 07:45 PT snapshot reports `v5.coverageBySport` near these shares, V1/V2 parity and a normal runtime.
