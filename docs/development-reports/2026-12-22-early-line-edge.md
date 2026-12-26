# Early-line edge: opening lines vs later lines (2026-12-22 UTC)

> **Correction, 2026-12-26:** the Underdog "standard" rows below also contain lines with a reduced or raised payout, so the
> 71.1% NHL and 58.7% NBA strong-lean figures are not Standard results. See
> [the corrected split](2026-12-26-sellable-hit-rate-plan.md#correction-to-the-december-22-early-line-report).

Task: EARLY-LINE-WATCH (owner question: do new props' opening lines give an edge?). Research only; nothing here is a
qualified selection or changes any gate. Read-only preview `scripts/preview/early-line-edge.cjs`, run 50972108611
(branch-only workflow, restricted reads, counts and rates only).

## Data
- Early-line ledger 2026-12-13 to 2026-12-22 (Pacific): 614 event docs, 363,254 events, 70,331 opening lines
  (first offer of a player/game/market/tier). Excluded 23,101 offers first seen after a polling gap (the Dec 14 gap
  poll and every afterGapMinutes event).
- 25,085 opening lines have an early-line forecast with identity; 18,373 have an official final (history()).
- "Moved" = a standard line whose last pregame line differs from its opening line (alternate ladders are not compared).
- 95% Wilson intervals; rows from the same game are correlated, so true intervals are wider. About 9 slates.

## 1. Lines that later moved: the opening line was softer
Side the line later moved toward, hit rate at the opening line vs at the last line:

| Slice | Moved rows | At opening | At last line |
|---|---|---|---|
| Underdog NBA standard | 1,175 | 60.1% (57.3-62.9) | 48.1% |
| PrizePicks NBA standard | 1,207 | 58.2% (55.4-61.0) | 51.0% |
| Underdog NHL standard | 90 | 67.8% (57.6-76.5) | 34.4% |
| PrizePicks NFL standard | 78 | 60.3% (49.2-70.4) | 55.1% |
| Underdog NFL standard | 34 | 70.6% (53.8-83.2) | 64.7% |

PrizePicks NHL standard lines almost never moved (9 of 501). This needs hindsight (you don't know the move at the
opening), so it shows the opening line is where the value is, not a rule you can bet by itself.

## 2. Can the model see the move coming?
Frozen V1's lean at the opening line matched the later move direction 74% of the time on Underdog NBA (n=1,175) and
69% on PrizePicks NBA (n=1,228). V4 is mostly at 0.5 on these rows and adds little.

## 3. Model lean hit rate at the opening line (no hindsight)
| Slice | Always-majority side | V1 all | V1 strong lean (|p-0.5|>=0.1) |
|---|---|---|---|
| Underdog NHL standard | 58.6% (Lower) | 63.6% (61.1-66.0), n=1,486 | 71.1% (67.8-74.3), n=755 |
| Underdog NBA standard | 52.4% (Lower) | 54.3% (52.6-56.0), n=3,162 | 58.7% (55.7-61.6), n=1,074 |
| PrizePicks NHL standard | 53.3% (Lower) | 55.7% (51.3-60.0), n=501 | 61.0% (51.2-70.0), n=100 |
| PrizePicks NBA standard | 51.6% (Lower) | 51.3% (49.5-53.1), n=2,942 | 51.5% (48.2-54.7), n=894 |
| NFL (both platforms) | small samples | 48-55% | not distinguishable from 50% |

Brier on standard opening lines is 0.23-0.27 for all models (near a coin flip except Underdog NHL, V1 0.226).
Alternate tiers (Goblin/Demon) are not comparable here: their hit rates mostly reflect the tier (Higher-only rows).

## Takeaways (research, not qualified)
- Opening lines that later move are clearly softer than where they settle, on both platforms in NBA.
- V1 at the opening line beats the always-majority baseline on Underdog NHL and Underdog NBA, most on strong leans.
  It does not on PrizePicks NBA standard.
- Next: keep collecting (qualification needs 10+ untouched slates and 300+ rows per slice), add slate-clustered
  intervals, and compare the same offers scored at the 6/9 AM line to measure the timing effect directly.
