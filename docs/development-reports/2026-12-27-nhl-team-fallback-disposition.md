# December 27 — NHL archive matchup fallback disposition

Tasks: RP-PUBLIC-MATCHUP-DETAIL-63 / RP-FULL-CONTEXT-MODEL-78 (partial). Coordination #1655 merged before this implementation.

## Production evidence motivating this repair

December 27 08:55 PT ordinary archived context run [52140153662](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52140153662), job 161227770757, reported reconciled team-matchup specialist counts of 794/1,759 PrizePicks NHL offers and 91/279 Underdog NHL offers. These are archival research, not complete context or independent qualification. The missing remainder is not proof of a particular cause. The existing bounded fallback returned a null result without distinguishing a failed read, team lookup, exact roster/game match, sample, or rate check.

## Scoped implementation

Keep the existing newest-first maximum of three independently verified packets and existing offer scope, clocks, player history, source reconciliation and team sample gates. Record only bounded aggregate source disposition, actual fallback offer counts by exact tier and supported market, matched/unmatched counts, packet attempts, and first failed check per inspected packet. Offers satisfied by the incumbent team source do not count as fallback lookups. Empty/unverified profile reads and unexpected packet evaluation remain fail-closed, and an attempted fallback remains in the denominator. No raw identities or probabilities in diagnostics. No pooled samples, new provider requests or frozen changes; no qualification or recommendation claim.

## Tests and acceptance

Three diagnostic regressions failed before the implementation; all 15 focused tests passed after adding a fourth regression for corrupt reads / unexpected evaluation failure. The reconstructed local scratch includes older unrelated dependencies, so the broader current-main suites require hosted CI (not a local pass claim). Verify exact PR head and all applicable hosted checks; then inspect ordinary post-merge fallback counts and reconcile missing samples by reason. Keep both roadmap tasks open; production diagnostic readback and qualification remain unverified.
