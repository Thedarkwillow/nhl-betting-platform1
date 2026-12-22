# Prior-profile factor validation (2026-12-21 Pacific)

## Implemented, not qualified
The prior-profile evidence index from #1351 supports prospectively captured, feature-only NBA personal foul rates and NHL player and opponent shot-quality rates. This change adds a read-only, bounded consumer of those sidecars. It verifies the immutable payload digest, reproduces the feature from its as-of profile reader, matches the specific original V5 pregame rescore and the original V4 snapshot (including original V4 revision, exact offer clock, threshold and start), checks the independent final, and excludes corrupted, conflicting, late and unsupported evidence. No raw names, per-offer scores or source rows are emitted. A corrupt/budget-exhausted read emits no results.

The eight candidate factors are NBA personal fouls per 36; NHL unblocked, blocked, missed shots, geometric high-danger chances and prior-only xG per game; opposing-team unblocked and geometric high-danger allowed per game. These are observed rate features, not probabilities or substitutes for explicit play-type or defensive charting. Foul-drawn, NBA PnR, NHL opponent xG, NFL route, coverage and blocking charting are not implied.

The fixed single-factor log-odds residual research grid is selected on training-only game-weighted loss, evaluated on later validation and an untouched historical holdout. Each requires >=300 resolved decisions, >=10 Pacific slates, >=30 games and both classes, with training/validation finals available before the next segment's first feature capture. Exact platform/tier/sport/market/period and both model revisions remain separate. Candidate improvements must be in both Brier and log loss against both parents; the reported game-level interval is descriptive only. Multiple factors and repeated reports require multiplicity-aware joint review and a genuinely frozen future confirmation; the code never emits an approved coefficient even if historical holdout supports the candidate. No positive result is presumed. Existing broader V5 factor fitting and production qualification remain under the Models lane.

## Integration / ownership
Models owns the qualification reporter and existing V5 evaluation. Call
`await require("./v5-prior-profile-fit-research.cjs").run(a,snaps,rows,{now:t})`
after the existing exact archived snapshot and official grade load in `scripts/report-model-qualification.cjs`, subject to its read/runtime budget. Publish counts-only under a distinct research label, not eligibility. This consumer does not dispatch duplicate jobs or change the Models-owned reporter. Add the new test to the full offline test manifest if not picked up by the suite. Confirm archived source profiles and nonempty index captures in the next eligible pregame window, then wait for independent finals and check each fit's chronology. Any approved coefficient requires a separate frozen prospective experiment and a multiplicity-aware joint test. Do not modify frozen V1–V4 or check off the roadmap merely because tests pass.

## Current known source/proof blockers
- #1355 NFL explicit actives and #1356 prewarm are separate pending hosted checks at writing; no production verification claimed.
- NBA official/ESPN foul reconciliation: 57/60 games, 655 player-game observations in the prior audit; NBA tracking coverage and explicitly tagged PnR defensive possessions remain separate.
- NHL shot-quality observation: 5/6 eligible games, 416 unblocked shots, missing coordinates 0 in the prior audit; chronological xG coverage and prospective sidecar entries need live evidence.
- NFL FTN charting source only: 15,328/16,257 source dropbacks matched (94.2855%); not independently official-final reconciled, not approved for commercial V5. Coverage scheme, all-player route and offensive-line grades are not in that sample. Confirm terms before any downstream model use.
- Latest checked live qualification (2026-12-22 02:57:55 UTC): 31 original snapshots, 215 rescoring documents, zero qualified/calibrated slices, 38,494 quarantined conflicts. V5 development comparison (4,625 decisions, Dec 21 06:37 UTC): V4 52.22%, V5 52.17%; Brier .249352 and .249251 respectively, no prospective reserve. These are not evidence of superiority.
- No roadmap item completed; no production coefficient changed; no paid requests or raw-data publication.

## Verification
Local `node --test test/v5-prior-profile-fit-research.test.cjs test/v5-prior-profile-evidence.test.cjs`: nine passed. Includes positive synthetic training/validation/holdout, sign reversal, low sample/late outcomes, constant feature, duplicate and grade conflict, exact parent and original V4 mismatch, immutable digest corruption, re-read source mismatch and read budget. Synthetic results are tests, not measured performance.
