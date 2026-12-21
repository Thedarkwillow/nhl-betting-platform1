# V5 grade recovery, live score attribution and confidence cohorts — 2026-12-20 PT

Research only; no promotion or completion of outstanding roadmap items. Frozen V1–V4 model files and revisions unchanged; no new schedule, no source-provider requests, no Discord qualification bypass.

## Production baseline (readback before this change)

The published `data/model-qualification.json` generated 2026-12-21 01:53:41 UTC contained 28 immutable snapshot documents, 189 V5 near-game rescore documents, 70 settlement documents, 4,952 participation voids, and 1,369 independently evidenced zero-stat settlements. Targeted older intraday readback recovered 8,979 exact historical grade join targets; 32,201 exact targets remained unresolved, and discovery was incomplete. These are join targets, not unique players or confirmed missing finals. The report had zero qualified slices and zero independently approved calibration slices. Run 50706830795 is the producing workflow. Run 50708901118 is the already-requested new V5 evaluator; it was still pending behind an earlier evaluation at the time of this report.

## Development changes

- Qualification-only older intraday grade discovery increases from two to eight existing settlement documents per targeted Pacific date, bounded by twelve minutes and 48 possible half-hour keys per date. Targets include the actual game-start date and following date, not only capture date. Diagnostics expose read bytes, fully probed days, budget limit and unresolved exact targets; no blanket completion claim.
- Immutable new snapshots and near-game rescores preserve actual native offered side/tier evidence copied from the verified original freeze, and per-factor score-with-input-removed evidence using the same V5 function, real other inputs and original weights. Scores, revisions and abstention policies are not changed.
- Counts-only V4 versus V5 audit: exact parent snapshot and revisions, earliest timely exact offered threshold, separate freeze and near-game lanes; actual score changes, abstentions, source candidate coverage, raw factor comparisons, leave-one-input-out changes and independently graded Brier effects. Zero learned weight is explicitly different from a missing source.
- Separate Standard and Goblin ranking, both same native board and unique chronological offer threshold; per original platform/sport/tier/market and sport-level aggregate, daily top 1%, 5%, 10%, 20%, 100% and best four, model-specific ranking, both models evaluated on identical selections. Rank only offered directions; archived offered-side evidence is preferred, exact legacy grade metadata can provide the original copied offer sides, and unavailable/conflicting evidence is explicitly counted. Missing grades stay selected, not losses or wins. Report hit rates, Brier, log loss and side counts; these are descriptive, not calibrated confidence or payout claims.
- Enhanced report is wired into the existing paper-grade workflow. No schedules added or modified.

## Verification

Local targeted unit/contract regression: 38 passing, zero failing (test/v5-confidence-audit, publish-paper-grade-performance, model-qualification, v5-pregame-rescore, challenger-v5-live, v5-multisport-context). Fixtures exercise behavior only; they are not production source data or performance results.

Production acceptance still requires a successful merged report with the new audit, timely actual immutable snapshot/rescore readbacks, exact source-specific nonzero weighted effects where independently supported, new held-out V4/V5 evaluation, and sufficient genuinely independent grades and calibration evidence. Zero weights, incomplete coverage and pending games remain visible. Do not mark any roadmap item complete from this development report.
