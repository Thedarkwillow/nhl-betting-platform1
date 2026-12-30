# Claude Models, 2026-12-30 (00:15 UTC run)

Tasks: RP-EVAL-RUNTIME-TIMEOUTS, RP-PAPER-DAILY-GRADE-65.

## V4 report stopped when a grade was archived during its start

Run 52609206078 published nothing. All four scoring jobs stopped with `split_inputs_changed_since_prepare`: the first job read 22
settlement documents, and the scoring jobs, a few minutes later, read 23.

The first job is meant to record which documents did not exist yet, so later jobs ignore them. Since #1555 (2026-12-25) settlement
documents are read through `sharedRange`, a third read method that this record did not cover. The digest check then stopped the run,
as designed, so no mixed report was published. V3 uses the same code.

`src/challenger-split-parts.cjs` now covers all three read methods. The end-to-end test also runs with an archive that has
`sharedRange`; that case fails on the previous code. No model, cut, gate or scoring rule changed.

Acceptance: the next full V3 and V4 reports on merged code publish. The proof of this exact case is a run where a settlement
document is archived between the first job and the scoring jobs.

## Private NHL grading reached its 30-minute limit

Scheduled run 52625576849 was cancelled at 30 minutes, after more than 23 minutes in the grading step. That step took 16 to 19 minutes
in the three earlier runs of December 29. The December 28 games had already been graded by run 52579844522, so nothing was lost. The limit is
now 75 minutes. Why the step is slow is not known; its scripts are in the private repository.

Acceptance: the push run after the merge, or the next scheduled run, finishes.

## Status

- Backlog at 23:34 UTC: 26,991 pending rows, all future or recent games, none overdue.
- The first scheduled power-play history run with `failureProofDetails` has not happened yet. The last one (52558199619) is on older code.
