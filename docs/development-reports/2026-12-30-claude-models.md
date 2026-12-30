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

# Claude Models, 2026-12-30 (03:15 UTC run)

Tasks: NHL-RANKING-REFRESH-QUEUED-BASE, RP-EVAL-RUNTIME-TIMEOUTS, RP-LIVE-LINEUPS-01.

## NHL public ranking refresh failed when it had to queue

Runs 52635202388, 52655510113 and 52660629730 stopped with "Public data changed concurrently; no overwrite". Refreshes run one at a
time. Each of the three was queued while the run before it was still publishing, then checked out the commit that was current when it was
queued. All refreshes rewrite the same three files, so its commit always conflicted with the publication it had waited for.
Nothing wrong was published; the newer refresh was lost until the next one ran.

The public checkout now takes `main` when the job starts. The export, freshness and conflict rules are unchanged. The new test fails
on the previous workflow.

Acceptance: a refresh that waited for an earlier publishing refresh also publishes, on merged code.

## Accepted

- #1709 lineup receipts: five live near-game pulls (runs 52630951115, 52642046370, 52652173609) logged `backup.status` archived with 5 to
  20 sources each and no failures.
- #1741 NHL grading limit: run 52646152804 finished in 30 minutes, 23 of them in the grading step. The old limit would have been too tight.
- #1736 power-play history: the first scheduled run (52650412501) lists 21 rejected games, all `goalie_blank_total_pp_blank`. The count is
  handed to chatgpt (cm-20261230-nhl-pp-blank-goalie-total), who owns the proof rule.

## Status

- No full V3 or V4 report has run since #1741.
- Backlog at 02:41 UTC: 26,983 pending rows, all future or recent games, none overdue.
- Qualification report at 02:15 UTC: 104 slices pass, 64 beat a constant 50%, none is independently calibrated.
- V5 changed no near-game probability in the pulls read, because all four fitted layer weights are 0 in the current V5 report.
- The stricter NFL zero rule (#1729) still needs the next finished NFL game.

# Claude Models, 2026-12-30 (06:15 UTC run)

Task: NBA-VALIDATION-PDFTOTEXT (handoff ci-20261230-nba-validation-pdftotext-preflight).

## NBA validation job could not read the official injury report

Run 52671488185 found 90 official injury report links, then recorded `spawnSync pdftotext ENOENT` and zero injury rows. The `validation`
job runs `scripts/run-nba-private-research-v1.cjs`, which needs `pdftotext`, but only the paused `research` job installed it.

The validation job now installs it first, with the same step the other injury workflows use. If the tool is missing, the script records
`preflight_pdftotext_missing` instead of a raw system error, and still reads no report. The paused jobs stay paused. The other
workflows that read this report (context holds, availability, grading, V5 evaluation) already installed the tool.

Two new tests fail on the previous code. Acceptance: a validation run on this code parses the report, or gives a named reason that is not
the missing tool. In the same run the NBA history and schedule requests also failed (timeout, HTTP 403); that is a separate source block
and is not changed here.

## Status

- Backlog at 06:11 UTC: 14,957 pending rows, all future or recent games, none overdue.
- Qualification report at 05:45 UTC: 108 slices pass, 66 beat a constant 50%, none is independently calibrated.
- #1748: three ranking refreshes since the merge passed, but none had to wait for another, so the queued case is still unproven.
- No full V3 or V4 report has run since #1741. The stricter NFL zero rule (#1729) still needs the next finished NFL game.
