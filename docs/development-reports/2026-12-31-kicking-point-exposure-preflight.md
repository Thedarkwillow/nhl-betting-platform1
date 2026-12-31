# NFL kicking-point opportunity — historical workload preflight (2026-12-31 PT)

Tasks: RP-FULL-CONTEXT-MODEL-78 / RP-CHALLENGER-V5-124. Counts-only, research, not qualification or a current participation claim.

## Actual gap

The ordinary 07:45 snapshot [52993270611](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52993270611), job 164084625785, verified 16,334 archived V1–V5 forecasts. Of 136 rows missing workload coverage, 133 were NFL kicking_points: PrizePicks Standard 8, Goblin 49, Demon 46; Underdog standard 13, native_variant 17. Three rushing-yards rows are separate. These are offer rows, not distinct kickers/games. The issue is not evidence that every row has the requisite number of prior games.

## Exact source explanation

Main scripts/morning-paper-research.cjs (45523ccba0367ec2ea63073c2e708d7dad095159) lines 56–61 uses market-prefix mapping to attempts, carries, targets, fg_att, or pat_att. The composite kicking_points market falls through to null workload. Main src/morning-prop-market-history.cjs (3d8aefd1deeb0cd86b240f0ef78d0cc58206701d) already requires explicit nonnegative integer field-goal and PAT makes and attempts and makes <= attempts before computing points. It emits fg_attempts, fg_made, pat_attempts, pat_made and kicking_points from eligible records. Current asset market definitions (304a4bbfd35d2716b430a11755190ba1867fe1e6) explicitly distinguish total placekick attempts from makes. This is a structural missing opportunity field, not a reason to infer present-day participation or to alter frozen models.

## Local preflight

Six focused offline tests passed against the exact current market-value function. Local scratch helper blob 1e598ee591fc6983b84744412d75db358a7bf98f and test 64ede00eb73169689d891cd01116554d540a1057. A prototype exposure join reads the already-indexed four components using the exact NFL player/event/market key. It requires identical team, opponent, game and publication times, final flags, nonvoid evidence, distinct target event and prior forecast cutoff. Each attempt market value must equal its own and its same-category made row's measured workload; all counts must be safe nonnegative integers, makes <= attempts, sum of attempts >0, and 3*FGM + PATM must equal the exact kicking-points outcome. Explicit zero for one category is accepted only when other measured attempts establish appearance. Absent or contradictory inputs are held, not zero-filled. The prototype returns FG and PAT exposure separately and does not mutate original history rows.

This is a local proof of a possible strict bridge, not a source replay nor a deployed scorer. Same clock alone is not independent source proof; prefer same native packet/row digest or an equivalent replayable source binding.

## Owner-lane next step

Handoff cg-20261231-kicking-point-workload requests Models (which owns src/v5-opportunity-research.cjs and overlapping history/scoring work) implement a V5-only verified opportunity feature from the same native row or strict source-bound index, retaining legacy history and frozen V1–V4 inputs unchanged. Preserve distinct field-goal versus PAT opportunities; require precise prior-row coverage and independent time-ordered evaluation before any positive coefficient. Verify ordinary actual per-platform/tier counts, eligible history and projected workload, independently graded holdout, and no additional archive scan, paid call, inferred participation or qualification. Do not claim that the 133 offers now have workload coverage or change any qualified gate. No checklist checkoffs.
