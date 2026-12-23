# 2026-12-22 PT — independent same-score grade CLI startup repair

Tasks: RP-FULL-CONTEXT-MODEL-78, RP-CHALLENGER-V5-124, SHARP-01, RP-PENDING-BACKLOG-128. Existing ChatGPT consensus-fit claim; Infrastructure sent explicit handoff in PR #1444. No model weights or settlement semantics changed.

## Actual failure and repair

- Production run [51232027592](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51232027592), job 158258663368, and run 51231584467 both emit Node warning: accessing non-existent property 'readCommitted' of module exports inside circular dependency. Both end independent_same_score_grade_unverified; no grade receipt proven. The CLI invokes gradeDay before its exports are assigned; the reader default captures undefined. Explicit reader passing and export-before-entry correct the startup defect. The CLI retains failure/abstention behavior, and outputs a fixed stage and allowlisted reason only (unknown errors redacted).
- Red reproduction against unchanged main: CLI regression fails, expected function, received undefined. Corrected focused tests: 22/22 pass, 0 failed/skipped, including existing grade, exact side, chronology, independent fit and fingerprint contracts. Fixture results are not live coverage. Hosted CI and next normal production receipt verification required.

## Immediate owner-directed related actions

- NBA final-status collector repair #1442 merged c36feb5d9044c6baaae10e26b4948d8bd7115a6f after all applicable checks. 185 previous score rejections are not yet recovered. No deletion or bypass of today's source claim.
- Manual [full grade 51240945037](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51240945037) dispatched once on main after verifying no active grade. Latest public pending backlog timestamp 03:23:19Z: zero overdue NFL; 1,105 NBA ready (1,103 decided, 2 ties), not yet independently published. Manual grade queue observed; no duplicate.
- Previous [NHL run 51191048496](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51191048496) stored nine independently verified special-teams games; 943 already archived, 9 fallback rejection holds, 10 missing shift publications. Manual [51241095758](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51241095758) dispatched default 15 on main after no active run; existing per-game bounds and markers intact. Verify actual readback and PP bridge; not assumed recovered.
- Existing [same-score record job 51240691802](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51240691802) queued on old code; do not duplicate. Existing tier evaluation 51230769162 underway. V5 prospective proof remains insufficient; all weights stay inactive absent chronological independent validation. No new costs, provider calls from grading, frozen changes or qualification claims. Broader roadmap items remain unchecked.

- 20:50 PT: Consolidated #1445's fine-grained grade/fit phases and allowlisted diagnostics, retained root fix and both regression tests; 23/23 focused combined tests passed. Supersede #1445 to avoid conflicting deployment. Actual next ordinary main production only proves recovery.
