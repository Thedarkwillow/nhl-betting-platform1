# Head-to-head and defense vs. position inputs

These are research features, not production probability adjustments. The scorer supports NBA, NHL, NFL, CS2, VALORANT, DOTA2, LOL and COD. The same two questions are separate in each sport:

- Head-to-head uses the target player against the exact upcoming opponent and reports appearances, mean, and above/below/push at the offered threshold. It does not substitute an earlier opponent, identity, or market.
- Defense vs. position uses other players in the same, independently verified role and role namespace. It compares what the target opponent allowed per appearance with what other opponents allowed, draws from disjoint samples, and withholds the ratio below five and 20 distinct games respectively. It is descriptive, not an adjusted defensive rank, pace/usage estimate, or projected probability.

Esports require exact comparable segment keys and COD also requires the verified mode. Roles are sport/title-specific and cannot be guessed from a team label. Upcoming role evidence and historical per-appearance role evidence need separately verified digest references and availability clocks. Input values must be independently authenticated upstream. The module validates scope, timing, and receipt shape but does not authenticate a caller's flags or download any source. Future facts, duplicate conflicts, mismatched scopes, and the future target game cannot enter an aggregate.

NBA/NHL native archive scenarios now receive head-to-head data. Those archives do not establish per-player game roles, so the native path leaves defense vs. position unfilled rather than treating the existing team/opportunity adjustment as positional defense. The NFL prior-week position and defense lane in PR #494 remains separate and unchanged. Esports sources do not automatically populate these features. Use `node scripts/independent-matchup-inputs.cjs <local-input.json> <new-output.json>` with a locally validated input containing `target`, `rows`, and numeric UTC epoch milliseconds `asOf`. The exact field contract is illustrated in the tests. Do not publish raw source rows or revise a previously frozen model packet.

Next acceptance: prove live source-role joins title by title, then isolate H2H and position defense on the same verified future offers and grade unchanged forecasts.
