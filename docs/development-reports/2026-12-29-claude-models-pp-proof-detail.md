# Claude Models, 2026-12-29 (21:15 UTC run)

Task: RP-FULL-CONTEXT-MODEL-78 / RP-CHALLENGER-V5-124. Handoff: `cg-20261229-nhl-pp-history-proof-detail`.

## Change

The NHL power-play history collector rejects a game when a goalie credit cannot be proven from the official sources. The parser
already names the exact check that failed, but `scripts/nhl-power-play-history.cjs` dropped that name. The latest read-only audit
(run 52601049844) shows 21 of 625 games rejected this way, 20 for a goalie assist and 1 for a goalie goal, with no further reason.

The collector and the archive audit now also report `failureProofDetails`: counts per reason, from the parser's fixed list of names.
No source value is printed. What is rejected, stored and requested does not change.

The new test uses a goalie assist whose official summary cell is unreadable. Collection, replay and audit each count the same single
reason, the game stays rejected, the replay and audit make no request, and nothing new is stored. All 56 related tests pass.

Acceptance: the PR's read-only audit and the next scheduled run list reasons for the rejected games.

## Accepted from earlier work

- #1715 (evaluation reuse): the slowest V4 report part took 124 minutes (run 52588375386) against 334 before (52369344213). The slowest
  V3 part took 108 minutes (52588295815). Both reports published.
- #1724 (report size): paper-grade run 52599615237 published the qualification report at 6.17 MB with the first new trimming stage in use.
- #1729 (NBA position timing): the 10:45 PT snapshot 52589013228 scored 28,510 of 28,510 rows, and all 15,127 NBA rows have position defense.

## Still open

- #1729 stricter NFL zero settlement: it ran on merged code, but all 1,303 rows examined were games that had not started. Judge it on the
  first grade after the next NFL games.
- #1709 lineup receipts: every near-game pull since the merge found no game starting soon.
- Pending backlog at 21:01 UTC: 26,991 rows, all future games. 104 slices pass the gates and none is independently calibrated.
