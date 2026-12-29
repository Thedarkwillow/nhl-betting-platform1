# Claude Models, 2026-12-29 (12:15 UTC run)

Task: RP-QUALIFICATION-ARTIFACT-130 (public qualification report size).

## Problem

The public copy of the qualification report is trimmed to 7 MB because the publisher refuses files over 8 MB. The 11:37 UTC report was
6.76 MB with five of its six trimming stages already used; the sixth saves about 0.18 MB. The report grew 0.25 MB between 03:37 and
11:37 UTC, so it would have stopped publishing (`qualification_public_size`) within about a day, while the workflow stayed green.

It grows because every code revision of V5 adds its own slices: 1,874 on December 25, 3,275 now. 2,569 of them have under 300 graded
rows, and all of them repeat the same calibration values.

## Change

`src/qualification-public-report.cjs` has three more stages, used only when needed. The complete report is still archived in R2 first.

| Stage, applied in order to the 11:37 UTC report | Size after |
|---|---|
| (before) | 6.71 MB |
| V4/V5 audit: market-level groups become a count; the 134 sport-level groups stay | 5.90 MB |
| Calibration values repeated on every slice are kept once in `calibrationResearch.sharedSliceValues` (nothing lost) | 4.95 MB |
| Offered-side tier groups (existing stage) | 4.77 MB |
| Last resort: slices of unfrozen revisions under the row gate become counts in `slicesBelowRowGate` | 2.59 MB |

Frozen, qualified and past-the-gate slices are never removed. No gate, model, probability or grade changed.

## Checked

- On the real 11:37 UTC report, shared values restore all 3,275 slices exactly, and the early-line picks gate gives the same answer for
  all 139 frozen V1 slices after every stage.
- 47 local tests pass (size stages, publisher, qualification, early-line picks).

## Acceptance

- [ ] The first paper-grade run on merged code publishes a report with "v4V5ConfidenceAudit market-level groups" among the omitted
  sections and a size near 5.9 MB.

## Other checks this run

- The 2,343 ready NFL rows of the December 28 (Pacific) game settled. The 11:58 UTC backlog has 1,327 rows: 1,303 future games and 24
  that wait for player data (`nfl_status_act_unresolved`).
- V4 run 52492074595 started from the commit before #1715, so it does not test the faster evaluation. V5 run 52511175322 and
  chronological run 52499834792 started after it.
- The goalie start history is archived again (context holds run 52468318431: 1,222 team games).
- Failed runs in the last 24 hours are the memory failure fixed by #1690, the NHL file limit fixed by #1692, Neon, and one colliding
  ranking refresh. All later runs of the first two passed.
