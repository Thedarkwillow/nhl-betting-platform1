# 2026-12-22 current offered-side consensus binding

Status: **implementation and local tests passed; hosted checks, merge, live readback, independent fit, and qualification remain pending**. Roadmap RP-FULL-CONTEXT-MODEL-78 / SHARP-01 / RP-GOBLIN-PROBABILITY-129 remain unchecked. No model or factor approved.

## Evidence and defect

11:39 PT run [51149074879](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51149074879), per the scoped claim PR #1415, had 218 NHL lineup scores, 209 changed, 178 matched sportsbook offers, 0 sameScoreEligible, and a same-clock receipt independently retaining 17 side observations. [11:51 PT production run 51151196202](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51151196202), job 157973285403, reported 237 NHL lineup scores, 228 changed, 178 matched sportsbook offers, 0 sameScoreEligible, 17 retained exact side observations and 0 verified fits. All 595 NHL Goblin entries remained incomplete-context shadow research; NBA scope unavailable, NFL zero eligible research. Those board offers expired, and no current or fully qualified recommendations follow from this evidence.

The caller attaches sportsbook and lineup context to unsided tier research rows before rankTier expands original offered sides. exactLineupScore requires an actual offered side and scope. Passing the original unsided row prevented eligibility even when later ranked rows met capture requirements. Repair evaluates the existing exact predicate per genuine offered side; keeps pending shared offer fit null; performs a bounded single fit lookup with exact side/tier, scope already enforced by fitLookup, and binds only a matching side's fit after rankTier. The internal map is stripped from ranked rows. Counts distinguish offer rows from side rows. No fits are copied across sides/tiers; no changes to frozen models, historical forecasts, source quotas, collector windows, approval/calibration gates, raw publication or paid requests. A newer code digest must not reuse prior-fit data for a different executable fingerprint.

## Tests

Local exact current-main files with copied repository dependencies, Node 24.24.0.
- Red: three targeted regressions reproduced zero lookups on legitimate unsided two-sided and split Lower offers.
- Green: 22/22 fresh-watchlist-context tests, including exact side/tier, no positive proof, stale score and no intermediate-map leakage.
- 93/93 combined focused tests (fresh-watchlist-context, incomplete-context-research, discord-bot-destinations, goblin-discord-routing); actual repository workflow copied for test that reads it. Full CI and ordinary postmerge production readback still required.

Claim #1415 merged 6c5cbbfb1c1d677f9ea48f631142e6b9f659cb03; active ChatGPT same-score scope and rank helper claim rechecked. The older open #637 only touches manual-native model bridge and roadmap, not these files (compare main and eb05c18c). Other open PRs have no changed-path intersection.

Acceptance: same-score eligible offer and side counts from ordinary verified live runs with exact context and quote receipts, independent fit proof only when existing 300 decisions/30 games/10 slates per training and holdout plus proper score, cluster interval and timestamp gates are met. Do not mark coverage or qualification complete from tests or nonzero score eligibility alone. Continue other lineup, historical workout/workload, identity, finals and role-source recovery under existing claims.

## Hosted compatibility regression and correction (12:29 PT)

The first PR #1417 hosted [Goblin watchlist daily record test](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51160863102) failed the existing explicitly sided fit test. Already-sided exact input rows must preserve their direct fit attachment; the intermediate map applies only to rows lacking an assigned side. Corrected that behavior without allowing cross-side or cross-tier fits. Existing full-context-consensus-fit tests now pass 15/15 on the local checkout, and the combined fresh context, consensus fit, score revision, incomplete context, bot and routing suites passed **113/113**. Recheck all hosted workflows on the new head before merge. No change to approval/calibration or weight criteria.
