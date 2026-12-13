# 2026-12-13 — Claude Models: V5 evaluation durable trigger (RP-V5-EVAL-CHAIN)

Run: scheduled task "Prop Nexus — Claude Models (v2)", 11:45 PT (outside protected windows).

## Finding
V5 evaluation (`challenger-v5-evaluation.yml`) last ran by workflow_run on 2026-12-12 04:50 UTC, while V4 evaluations kept succeeding (12:32 and 23:02 UTC Dec 12, 12:55 UTC Dec 13).

The trigger chain is:

`Model challenger chronological evaluation` (schedule 05:05 UTC / dispatch 10:20 UTC) → v2 → v3 → v4 → v5

That is four `workflow_run` hops. GitHub follows at most three, so V5 never fires when the root is a schedule or dispatch run. Earlier V5 runs line up with roots that were pull_request runs or hand dispatches lower in the chain. For example, the Dec 11 05:07 UTC V5 run came from V4 48710479046, which came from V3 48710336860, which came from V2 PR run 48710160208.

## Fix
- V5 gets its own crons at 03:30 and 20:00 UTC. That is 19:30/12:00 PST and 20:30/13:00 PDT, outside 05:50–07:40 and 08:50–10:40 PT. V4 usually finishes around 02:40 and 16:50 UTC.
- The scheduled run reaches the report job. The in-job protected-window skip is unchanged.
- The workflow_run trigger stays, so it still works whenever the chain is short enough.
- V5 needs no V4 artifact. It recomputes frozen V4 (`src/challenger-v4-evaluation.cjs`) and checks the V4 revision.
- New regression test `test/challenger-v5-workflow.test.cjs` checks that crons exist, stay outside protected windows in both PST and PDT, and that the skip is kept.

Tests: `node --test` on the v5-workflow, v5-injury-layers, challenger-v5, challenger-v4 and publish-pickfinder-derived tests: 27/27 pass.

## Acceptance (still open)
One `schedule` event V5 run on main concludes success and publishes `data/challenger-v5-evaluation.json`. Manual run 49148845703 (dispatched 18:45 UTC Dec 13) was still in progress when this was written. RP-V5-EVAL-CHAIN stays unchecked until a scheduled run is verified.
