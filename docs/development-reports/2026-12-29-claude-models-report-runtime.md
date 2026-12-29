# Claude Models, 2026-12-29 (09:15 UTC run)

Task: RP-EVAL-RUNTIME-TIMEOUTS (V2, V3, V4 and V5 evaluation reports).

## Problem

GitHub stops a job at 360 minutes and ours are limited to 355. The slowest part of V4 report run 52369344213 took 334 minutes; the
next run (52407274093) took 286. The time grows with every graded slate, so the V4 report was close to failing again.

## Cause

Measured on the committed finals (cutoff 2026-12-29T01:00Z). Each part refits the model without one feature group at a time, and two
results were computed again for every group although nothing they depend on changes:

| Step, one market | Time |
|---|---|
| Build training rows, NHL shots (106,602 rows) | 14.8 s |
| Build training rows, NBA points (83,831 rows) | 11.1 s |
| Fit the model on those rows | about 2.5 s |
| Opponent factor of one NBA points forecast | about 36 ms |

The V4 reserve split scores 22,420 forecasts, and its factors were scanned again for each model and each group.

## Change

`src/evaluation-reuse.cjs` keeps both results while a report is evaluated. The frozen model files are not edited and still do every
calculation; the opponent factor is kept per market, opponent and forecast clock, and the training rows from the first refit on. Only the
newest 30,000 rows of a market are kept, which is all the frozen fit reads. No model, probability, gate, cutoff or schedule changed.

## Checked

- Real finals, V3 and V4 with three feature groups each (full parity results are in the pull request): NFL receiving yards identical.

- Synthetic leagues: V2, V3 and V4 reports are byte-identical with and without reuse (`test/evaluation-reuse.test.cjs`).

## Acceptance

- [ ] The first full V4, V3 and V2 reports on merged code publish, and the slowest V4 part is well under 334 minutes. If so, one job per
  split may be enough again, which frees two runners per report.

## Other checks this run

- The 08:35 UTC backlog has 2,367 overdue NFL rows from the December 28 (Pacific) game. 2,343 already have their final and wait for the
  03:50 PT grade; 24 wait for player data. Earlier NFL games behaved the same way.
- No near-game lineup pull has had a game to read since #1709 merged, so its live check is still open.
- NHL grading run 52464513551 and ranking refresh run 52468177267 are green on #1709 code.
