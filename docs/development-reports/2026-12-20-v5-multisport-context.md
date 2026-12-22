# Dec 20 — V5 multisport context integration (development only)

Owner directed all additional NBA/NHL/NFL factors into V5; no new timers, no new paid requests,
no frozen-file modifications and no recommendation approval. Existing roadmap requirements remain
open: RP-CHALLENGER-V5-124, RP-08-DETAIL-01, RP-09-DETAIL-02, RP-LIVE-LINEUPS-01,
RP-LIVE-QUOTES-01, RP-WITH-WITHOUT-SPLITS-112, RP-NBA-MINUTES-USAGE-113,
RP-NHL-ICE-TIME-LINES-114, RP-NFL-SNAPS-TARGETS-115, RP-OPPONENT-ABSENCE-116,
RP-AFFECTED-REFORECAST-119 and RP-QUALIFICATION-ARTIFACT-130. No roadmap boxes checked.

## Implemented and connected

- The existing V5 Standard evaluator, actual immutable V5 pregame snapshot and near-game
  rescore share the same candidate/weight/apply code. V5 inherits all frozen V4 features.
- Observed official-final history only: independent L5, L10, L20, H2H, actual home/away
  and prior appearance-rest cohorts; missing/contradictory/future records fail closed.
- Existing exact-market past-only helper: opposing defense, historical workload and share,
  opponent-conditioned workload, NFL measured snap share, NHL strength exposure.
- Existing archived, digest-backed specialist sources: NFL position and weather and
  rushing efficiency, NBA exact starter position and geometric/tracking shot-zone
  defense, NHL exact skater position and confirmed starter saves, all-sport team
  matchup. Tracking-zone adapter depends on #1301; no pretend source receipt.
- Existing verified PropLine consensus reader joins two-sided exact half-lines by
  player/event/market/time, at decision clock (under 30 minutes old, 2+ distinct books).
  Historical V5 evaluation reads actual archived receipts at the original offer clock.
  No new provider request. Missing NBA odds remains explicit.
- Exact sport/platform/tier/market coefficients. Earliest available official outcomes
  train, a later nonoverlapping chronological cohort validates, then a separate test
  evaluates paired Brier and log loss by game. Each development fit and validation
  needs at least 300 decisions, 10 distinct slates, 30 distinct games. Non-improving,
  absent or insufficient coefficients stay zero; no tier/market borrowing.
- Standard and alternate-tier evaluation use the same logic. Alternate report publishes
  a separate developmental fit and held-out comparison, existing prospective reserve
  figures remain unaltered; actual V5 snapshots load only older matching reports.
- Factor-level same-game paired differences, input counts, changed score counts and
  restricted row-level candidate evidence. No synthetic rows in production.
- Existing #1300 V5 role/workload research and #1301 tracking role comparator remain
  separate independently graded V5 challengers; this change does not promote them.

## Explicit remaining coverage / source audit

| Factor | Existing evidence or gap |
|---|---|
| NFL red-zone, routes, goal-line carries, target share | Existing NFL PBP/weekly usage modules and workload market inputs; individual route/goal-line source completeness and exact timely scenario fit not yet demonstrated. |
| NFL OL/DL matchups, coverage schemes, blitz, coach play-calling | Actual phase/position snaps support role analysis; dedicated current scheme/trench/coach source joins still unverified. Do not substitute position labels for measured matchup. |
| NFL pace/run-pass script | Existing nfl-qb-pace-proe and rushing-efficiency research; current archived rushing specialist feeds V5 when verified. Full market script coverage remains open. |
| NBA usage, rotation, shot attempts, pace, shot zone, starter/bench | Existing frozen V4 fields, #1300 and #1301 sources; archived verified candidates now enter V5. Tracking source readback and exact confirmed lineups remain open. |
| NBA potential assists, rebound chances, blowout risk, detailed on/off | No universal verified archive for these inputs; box-score assists/rebounds not opportunity counts; do not infer blowout risk from final score. |
| NHL goalie, PP/PK, shot/point opportunity, ice time | Existing NHL context and strength exposures; actual current PP1/PP2, EV/PK unit assignments not fully verified. |
| NHL xG, high-danger, blocked/missed attempts, zone deployment | Existing NHL shot quality and opportunity research; use only authorized archived exact rows; all-player/time coverage and V5 live candidate verification still open. |
| Rest, home/away | Measured prior appearances and archive venue, not assumed travel or rest schedule. True team travel/mileage remains open. |
| Current line movement, multi-prop correlation | Existing line watcher/lineup engines; correlations belong in joint entry evaluation, not single-offer probability. Line trajectory source-of-truth joins still need validation. |
| Confidence/Discord | #1302 independent calibration and separate delivery gates; no promotion or Discord recommendation change in this PR. |

## Verification

Local syntax checks of edited modules and 11 focused Node tests pass, including the existing
V5 blend and tier tests; two frozen-revision tests initially could not run from the partial local
source checkout due to missing unrelated dependencies (hosted complete checkout required).
No production readback or accuracy improvement is claimed. After hosted applicable tests
pass, merge outside protected windows; wait for actual existing V5 evaluation, tier and pregame
jobs. Inspect real candidate coverage by market, paired factor results and changed probabilities,
then keep unqualified weights neutral. Avoid duplicate paid pulls or job dispatches.
