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
