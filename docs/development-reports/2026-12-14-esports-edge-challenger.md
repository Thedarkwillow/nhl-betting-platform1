# Esports edge challenger and new-prop watch (2026-12-14 UTC)

Lane: Claude Esports (manual project thread, owner request 2026-12-14). Claims: ESPORTS-EDGE-CHALLENGER, ESPORTS-NEW-PROP-WATCH in `coordination/claude-esports.json`.
Merged: PR #1164 (squash 77bfb135). No master-roadmap checkbox changed; nothing promoted.

## 1. Edge challenger (research only)
Code: `src/esports-edge-challenger.cjs`, `scripts/evaluate-esports-edge-challenger.cjs`, workflow `esports-edge-challenger-evaluation.yml`.
Features added to each title's current model: win probability (map Elo), map pool, role, pace, roster/patch/break flags, event tier. Each is residual-calibrated from earlier rows only (fixed pseudo-counts, factor bounds 0.85-1.15). Frozen forecasts and `src/esports-kill-model.cjs` are unchanged.

Evaluation run: https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49194073872 (success; aggregate JSON kept as run artifact).

### Rolling-origin ablation (mean log score, higher is better; proxy lines)
| Title | Rows | Current | +winProb | +mapPool | +role | +pace | +roster | +tier | all | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| COD | 9,542 | -3.6759 | -3.6775 | -3.6768 | -3.6767 | -3.6753 | -3.6781 | -3.6774 | -3.6778 | no clear difference for any feature |
| CS2 (Kaggle v15) | 24,785 | -3.4554 | -3.4554 | -3.4558 | -3.4549 | -3.4554 | -3.4554 | -3.4554 | -3.4556 | no clear difference |
| Valorant | 2,725 | -3.4649 | -3.4635 | -3.4672 | -3.4671 | -3.4679 | -3.4654 | -3.4674 | -3.4691 | no clear difference |
| Dota 2 (per map) | 20,885 | -2.6089 | -2.6078 | n/a | -2.6058 | -2.6078 | -2.6073 | -2.6068 | -2.6057 | role and all: beat current (95% CI above zero), small (+0.003) |
| LoL (per game) | 88,274 | -2.1433 | n/a | n/a | n/a | -2.1429 | -2.1430 | -2.1429 | -2.1425 | pace, roster, tier, all: beat current, very small (+0.0008) |

### Graded offer replay (prospective graded non-push rows, binary Brier, lower is better)
| Title | Rows | Frozen model | Base replica | +winProb | +mapPool | +role | +pace | +roster | +tier | all |
|---|---|---|---|---|---|---|---|---|---|---|
| COD | 191 | 0.2450 | 0.2625 | 0.2568 | 0.2658 | 0.2632 | 0.2709 | 0.2690 | 0.2639 | 0.2760 |
| Valorant | 88 | 0.2390 | 0.2392 | 0.2466 | 0.2412 | 0.2415 | 0.2400 | 0.2454 | 0.2418 | 0.2597 |
| CS2 | 0 | pending (Kaggle v16) | | | | | | | | |

Notes:
- Valorant base replica matches the frozen model (0.2392 vs 0.2390), so the replay is a fair comparison there; no feature improves on it.
- COD base replica is worse than the frozen model (0.2625 vs 0.2450). The frozen COD forecasts used match-page rows and mode sequences available at freeze time that the replica does not rebuild, so COD replay deltas compare against the replica, not the frozen model. Open item.
- Higher rate on graded lines: COD 34%, Valorant 39% (outcomes lean Lower).
- Dota 2 and LoL have no graded offer archive yet (Dota 8 pending; LoL offseason).

### Verdict
No edge feature is ready to promote. Dota 2 role and LoL pace/roster/tier show statistically positive but very small gains on proxy lines and have no graded offers to confirm them. COD, CS2 and Valorant show no gain; on graded lines every feature is equal or worse. Qualification rules unchanged.

## 2. New-prop watch
Code: `scripts/esports-new-prop-watch.cjs`, workflow `esports-new-prop-watch.yml` (:07/:37 UTC, skips protected windows, one request per league, stops on 429/403). Writes only when a board changes: capture document, movement document (first-seen line and clock, line/tier changes, removals) and index under `morning/esports-partner-offers-v1/watch/`. Freezes only titles with newly listed props.

First run https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49194076366 (success): CS2 baseline 66 rows and Valorant baseline 20 rows captured and frozen; Dota 2 no pregame offers; COD returned HTTP 429 on the fourth request and the run stopped (LoL not requested). Pacing to be rechecked on the next scheduled runs. Early-line edge (first-seen line vs later line vs outcome) needs graded rows that carry first-seen data; not measured yet.
