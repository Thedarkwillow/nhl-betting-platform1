# PrizePicks payout signal in the partner feed

December 14, 2026 Pacific · Research only · No payout is verified by this report

## Field census

The archived 6/9 AM partner snapshots keep the 22 normalized columns in
`src/partner-prizepicks-board.cjs`. None of them is a payout or price. To check the raw
feed, `scripts/partner-payout-field-census.cjs` made one free, unauthenticated request each
for NHL (league 8) and NFL (league 9) at 17:05 PT and logged only key names, types and
aggregate counts (runs 49435022573 and 49435272416). NBA was excluded under AGENTS.md.

Projection attributes with a pricing-like name: `odds_type`, `adjusted_odds`,
`allowed_wager_types`, `is_promo` (all false), `refundable` (all true),
`flash_sale_line_score` (all null) and **`probability_of_more`**. No attribute or
included record carries a multiplier or payout.

`probability_of_more` is null on every Standard row and a number on every Goblin and Demon row:

| Sport | Tier · access | Rows | Min | Median | Max |
|---|---|---:|---:|---:|---:|
| NHL | Goblin · over | 192 | 0.533 | 0.711 | 0.847 |
| NHL | Goblin · under_or_over | 111 | 0.530 | 0.582 | 0.674 |
| NHL | Demon · over | 1,647 | 0.050 | 0.145 | 0.470 |
| NHL | Demon · under_or_over | 249 | 0.205 | 0.381 | 0.469 |
| NFL | Goblin · over | 887 | 0.531 | 0.709 | 0.846 |
| NFL | Goblin · under_or_over | 120 | 0.530 | 0.559 | 0.739 |
| NFL | Demon · over | 2,385 | 0.050 | 0.175 | 0.470 |
| NFL | Demon · under_or_over | 191 | 0.159 | 0.424 | 0.469 |

Goblins sit strictly above 0.53 and Demons strictly below 0.47, with Standard implicitly
0.5, and values have four decimals. Two-sided alternates sit closest to 0.5, which fits
the per-side tier flip in `sideTier()` (Less = 1 − p). This looks like the operator's own
pricing probability. It is the operator's number, not a calibrated probability, and it must
not enter model inputs or qualification.

## Working hypothesis (unverified)

Power payout ≈ published Standard multiplier × Π (0.5 / p_i), where p_i is the chosen side's
probability (`probability_of_more`, or 1 − p for Less), then rounded, with same-game and
floor/cap adjustments. The owner's earlier previews are roughly consistent in size (for
example, three Goblin 0.5 SOG legs plus one Standard at 2.5× implies p ≈ 0.79 per Goblin),
but their p values were not archived, so this is not a test. The two Rudolph swaps
(82.9% vs 92% retained) also show that companion legs matter.

## Test plan

Owner builds lineups in the PrizePicks app and records the displayed quote without
submitting. Each quote is logged with the exact legs, sides, Power/Flex, every displayed
outcome multiplier and the time. The board's `probability_of_more` for each leg is read from
the same 15-minute early-line poll.

1. Two-pick Standard Power from different games (expect 3×), as a control.
2. Two-pick Power from different games: one fixed Standard leg plus a second leg moved
   across one player's Goblin rungs, Standard and Demon rungs (six to eight quotes).
3. The same swap in three- and four-pick Power, to test whether factors multiply.
4. Less on an under_or_over Goblin and Demon row.
5. The same two legs from the same game and from different games, to measure the
   correlation adjustment.
6. Four or five Goblins with p above 0.8 (floor) and four Demons with p below 0.1 (cap).
7. Flex 3-, 4- and 5-pick versions of two of the above.

About 25 quotes. The hypothesis is accepted only if it predicts held-out quotes within the
displayed rounding.

## Dependency

The capture archive drops `probability_of_more`. Storing it needs an additive sidecar or
slice, because the 22-column row format is length-checked and frozen replays must stay
identical. That change belongs to the capture owner.
