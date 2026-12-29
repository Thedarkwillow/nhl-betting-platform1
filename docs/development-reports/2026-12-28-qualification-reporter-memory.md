# Qualification reporter memory recovery — Dec 28, 2026 PT

Tasks: RP-PAPER-DAILY-GRADE-65 / RP-GOBLIN-PROBABILITY-129 / RP-QUALIFICATION-ARTIFACT-130. **Outstanding.** This is a coordination handoff, not a deployment or gate change.

## Actual production evidence

Three ordinary qualification executions have failed at the V8 heap limit: [52300105390/job 161745214003](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52300105390/job/161745214003), [52302268744/job 161772058666](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52302268744/job/161772058666), and [52312571779/job 161794201692](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52312571779/job/161794201692). The last started at 14:56:22Z, fatal OOM at 15:06:52Z and emitted model_qualification_skipped at 15:07:20Z; wrapper success is not qualification success. Latest published report was generated 08:16Z: 104 basic qualification-gate slices, 62 beating neutral, 0 independently calibrated slices, modelApproved false. The independent backlog report at 15:14Z retained 2,968 pending (2,966 future/recent and 2 overdue NFL player-absent-from-final cases). Backlog improvement is not proof of settlement or model qualification.

## Local tested candidates

Both exact unified diffs, base blob hashes, coverage constraints and acceptance details are in [#1672 comment 8155779327](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1672#issuecomment-8155779327). The five source/test blobs on current main matched the local bases at review, and all 27 open PR path lists were checked.

1. Qualification-only opt-in grade projection retains exact identity, clocks, actual/outcome, offered sides, baseline and settlement proof; leaves regular grade paths unchanged. Counts-only phase instrumentation. Synthetic 60,000 grade appearances: retained V8 heap 346 to 39 MiB. 
2. Share same-appearance calibration proof and side evidence across model slices; retain exact model-specific probability and release completed groups. Synthetic 120,000 appearances: retained V8 heap 487 to 240 MiB. Complete report/rejection byte digest and independent calibration fixture parity verified. Combined 65/65 focused local tests.

Both are synthetic benchmarks, not archive readbacks or proof of the exact production OOM stage. No frozen prediction, acceptance gate, model weight, provider budget or scheduling changes.

## Ownership and acceptance

Models owns reporter, core and both affected tests; ChatGPT owns grade loader. Handoff cg-20261228-qualification-reporter-oom requests integrated scope or explicit release; no implementation PR competes with active Models ownership. After exact current main and path/claim recheck, all applicable hosted CI must pass before eligible merge outside protected windows. Verify ordinary actual phase logs, successful new report publication and independent calibration/approval counts, not merely wrapper status. Do not duplicate active jobs. No roadmap checkbox changes.
