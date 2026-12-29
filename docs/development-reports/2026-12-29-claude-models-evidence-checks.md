# Claude Models, 2026-12-29 (18:15 UTC run)

Tasks: RP-PENDING-BACKLOG-128, RP-FULL-CONTEXT-MODEL-78 / V5-LIVE-CONTEXT-COVERAGE. Two stricter evidence checks that ChatGPT asked this
lane to adopt (handoffs cg-20261227-nfl-overdue-discovery-resident-guard and cg-20261229-nba-listed-position-identity-cutoff).

## NFL zero settlement

`scripts/resolve-pending-participation.cjs` settles an NFL player at zero only when ESPN's category leaves the player out and its team
total equals the official one. ESPN values were read with `Number()`, which turns null, blank text, `false` and an empty list into 0, so an
incomplete box could look reconciled. Now:

- each value must be an exact whole number (negative yards allowed), otherwise the row stays pending;
- each listed athlete needs a valid ESPN id, and no id may appear twice (`nfl_zero_espn_athlete_ids_unreadable`);
- the team score used for kicking zeros follows the same rule. This part was not in the handoff.

No malformed ESPN box is known in the archive, and zeros already settled are not rewritten. The current nflverse weekly roster file has only
whole-number ESPN ids or blanks, so the id rule does not drop valid players.

## NBA listed position in V5

A position printed on a PrizePicks board was dated from the board, even when the official id that ties the name to a player was captured
later. It is now dated from the later of the two. A name with two possible ids is still left out.

In the committed finals, 53 of 1,540 NBA player and team pairs were first captured after December 13, the day the board reads begin, so few
players can be affected. For live forecasts nothing changes: at forecast time a later id was never available. Only the evaluation, which
looks back at earlier offers, could have used a position too early. Frozen models, forecasts, weights and gates are unchanged.

## Checked

- Both new tests fail on the previous code and pass now, in either document order; 64 related local tests pass.

## Acceptance

- [ ] The first paper-grade run on merged code completes its participation step with no `*_unreadable` reason on real rows.
- [ ] The first V5 report and the next 07:45 PT snapshot on merged code publish, with NBA `positionDefense` coverage close to today's
  8,719 of 8,719 rows.

## Other checks this run

- The December 29 07:45 PT snapshot is accepted (run 52555816756): 15,208 of 15,208 rows scored by all five models, parallel copy identical,
  finished 09:02 PT.
- #1715 (reuse of repeated calculations): the slowest V3 part took 100 minutes on merged code (run 52555023525) against 213 the day
  before (run 52360588977). V2 run 52524622189 published. V4 still has no full run on merged code.
- Backlog 18:08 UTC: 1,303 pending, all future NFL games.
- Report 17:45 UTC: 104 slices pass the gates, 64 of them beat a constant 50%, none is independently calibrated. The public copy is
  6.93 MB, so the #1724 trimming stage has not been needed yet.
- No near-game lineup pull has had a game since #1709.
- Failed runs in the last 24 hours are the memory failure fixed by #1690, the NHL file limit fixed by #1692, Neon, and one colliding ranking
  refresh. Later runs of the first two passed.
