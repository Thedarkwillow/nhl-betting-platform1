# Claude Models — 2026-12-15 (scheduled run, 17:00 PT Dec 14)

## Found
- `challenger-v3-evaluation.yml` report job: every report run since Dec 12 was cancelled at its 90-minute limit
  (48966270662, 49028678296, 49103503848, 49162839434, 49266853524, 49269352644, 49409409163).
  Last successes: 48889686880 (64 min), 48768056605 (84 min). Runtime grows with graded volume.
- `paper-grade-performance.yml` report job: limit 20 min, successful runs take 17–18 min.
  49430176614 and 49391029923 were cancelled at 20 min in the sportsbook/context-holds steps, so the
  pending-backlog and per-slice qualification steps were skipped.
- PR #1178 (another session) adds the V3/V4/V5 heap setting to V2 and chronological evaluations. Not duplicated here.

## Change (branch claude/project-thread-bfs3k5)
- V3 report timeout 90 → 240 min (same as V4). Paper grade report timeout 20 → 60 min.
- Workflow config only: frozen scorers, inputs, gates and schedules unchanged.

## Acceptance (pending)
- One successful V3 report job and one successful paper-grade report job on main, with durations recorded.
