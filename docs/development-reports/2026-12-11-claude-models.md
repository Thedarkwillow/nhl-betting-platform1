# 2026-12-11 — Claude lane: models (V1–V5, tiers), snapshots, qualification, grading

Lane owner: claude-models. Evidence only; no checklist item is checked off from this report. Previous day:
[2026-12-10 report](2026-12-10-claude-models-grading.md).

## 00:45 PT — parallel snapshot reproduces exactly (RP-CHALLENGER-V5-124 / RP-123)

- **Verifier** [48710704871](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48710704871) (success). It re-ran V1–V4 sequentially in one process at multi-runner trial 1's own clock (2026-12-11T02:43:53Z), without writing to the archive, and compared each archived prediction read back from the restricted archive.
  - 7,810 archived rows, 7,810 matched, 0 unmatched.
  - V1, V2, V3 and V4 each: 7,810 compared, **7,810 identical**, 0 different, max absolute difference 0. Verdict `identical`.
  - Sequential reproduction: 4,237 s, peak RSS 7,960 MB.

  | Stage | Seconds |
  |---|---|
  | score_v2 | 249 |
  | score_v3 | 1,236 |
  | score_v4 | 2,237 |

- **Conclusion.** Multi-runner trial 1 ([48700402443](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48700402443): 52 min, `verified_identical_v1_v2`) produced outputs identical to sequential scoring for all four frozen models, and its archive reads back intact.
- **Still open.** The fallback and the 330-min timeout stay until a **second** successful timed run (scheduler slot 07:45 PT Dec 11). The parallel path stays enabled for that run.

## 11:00 PT — second timed snapshot success, grading, qualification, NBA identity root cause

### Snapshot reliability established (RP-CHALLENGER-V5-124 / RP-123)
- **Trial 2:** [48817195709](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48817195709), dispatched by the Cloudflare scheduler at 07:45:35 PT. **Second successful timed run.**
  - 49 min end to end; workers V1+V3 28 min, V2+V4 49 min; `status.parallel = verified_identical_v1_v2`.
  - Peak RSS: parent 7.8 GB, workers 7.8 and 8.0 GB.

  | Stage | Seconds |
  |---|---|
  | read_grades | 53 |
  | finals_as_of | 111 |
  | index_and_training_rows | 176 |
  | score_v1 | 322 |
  | score_v2 | 362 |
  | score_v3_v4_parallel | 1,865 |

  - **4,985 of 4,985 eligible rows archived before game time:**

  | Platform / sport | Rows |
  |---|---|
  | PrizePicks NHL | 714 (Demon 602, Goblin 77, standard 35) |
  | Underdog NHL | 139 |
  | PrizePicks NFL | 3,451 |
  | Underdog NFL | 681 |

  - Morning scheduling resolved the earlier missing NHL predictions.
- Together with the sequential reproduction (7,810 of 7,810 identical, all four models), two timed successes establish reliability.
- **Proposal, not applied:**
  - Keep the snapshot job's 330-min timeout, because the sequential fallback needs about 4 h.
  - Lower the worker timeout from 240 to 120 min and the worker wait from 210 to 120 min. Workers took 28–51 min, so a stuck worker would fall back sooner.
- **Snapshot cron:** GitHub ignored the timezone key (`45 7` fired at 23:48 PT). [#1050](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1050) uses explicit UTC (15:45/18:45 = 07:45/10:45 PST). The scheduler skips the slot when a run exists. PDT shift noted for March.
- 10:45 slot: [48850816485](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48850816485), scheduler dispatch, running on three runners.

### Grading and qualification
- Pending backlog (15:09Z): **future events only (14,611)**. The 744 Dec 9 NHL rows and all Dec 10 completed games settled; 0 unresolved.
- `data/model-qualification.json` (15:10Z): 3 archived snapshots, 90 slices, every slice with an exact `modelRevision` (#1045), `rejected.noRevision = 0`, **0 qualified**.
  - The graded prospective slices so far are Underdog NBA alternates from Dec 10 (for example steals: 88 rows, 1 slate; V1 Brier 0.2473 against historical 0.2308).
  - The ≥10-slate, ≥300-row gates are unchanged.

### NBA identity: today's missing game is the NBA Cup championship (correct abstention)
- [#1051](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1051) and [#1054](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1054) add counts-only diagnostics. Diagnosis [48853058721](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48853058721) shows `nba_preview_unavailable_day0_no_official_preview_routes` and no per-game exclusions.
- **Cause:** 2026-12-11 has a single NBA game, the NBA Cup championship (neutral site, not a regular-season game). The official preview-link pattern accepts only regular-season game IDs (`002…`), so the final has no preview route.
  - This also explains Dec 10's 120 rows for "the Dec 11 game" and today's 128 Underdog NBA rows.
- **Decision:** leave it excluded. A one-off neutral-site final would break the frozen models' home/away and venue features, and widening the ID pattern isn't justified for one game a year. The Dec 10 transient-403 fix (#1027) remains useful.

### V5 inputs
- The morning snapshot had 0 matched pregame decisions: the only holds document came from a stray overnight cron (06:52 PT), before the board.
- Holds were dispatched by hand at 10:45:51 PT ([48850872227](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48850872227)), after the 10:45 snapshot clock, so that run correctly won't use them.
- Handoff `cm-2026-12-10-scheduler-new-workflows` (Cloudflare dispatch every 15 min, 10:05–18:50 PT) remains open.
