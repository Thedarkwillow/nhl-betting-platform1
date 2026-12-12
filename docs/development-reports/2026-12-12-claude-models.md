# claude-models — 2026-12-12 (UTC)

Lane: traditional sports, V1–V5 evaluation, V5, Goblin research, grading. Owner prompts on Dec 11 at 16:45 and 16:50 PT.

## Grading audit (00:45–01:00 UTC)

- `data/pending-backlog.json` (22:49 UTC): all **24,731** pending rows are `future_event` (NFL 22,931; NHL 1,800). There are 0 `missing_final`, 0 `identity_failure` and 0 `unresolved_settlement` rows. **No outstanding NBA, NHL or NFL grading failure.**
- Paper chain decided rows: NBA 2,001 (0 pending), NFL 1,310.
- Qualification (`data/model-qualification.json`, 22:50 UTC): 5 snapshots, 90 slices, **0 qualified**.
  - NHL and NFL snapshot rows are all pending: Dec 11 NHL games and the Dec 13–15 NFL slate.
  - Underdog NBA has 614 decided rows on 1 slate.
  - The ≥10-slate gate cannot be met before Dec 20 at the earliest, so Goblin, Standard and Demon slices stay unqualified. **No recommendation is generated or published;** this is the gate working as designed.

## Snapshot (pregame predictions)

- 15:45 UTC run 48817195709: 49 min, `verified_identical_v1_v2`.
- 18:45 UTC run 48850816485: 62 min, verified identical. All 10,120 eligible rows were scored by V1–V4; every coverage group has priorSeven, opponent and workload context for all rows. Peak memory 7.9 GB.

## V5 full-context integration — #1085 (merged)

- **Blocker:** context holds decide availability only within about 3 h of the start, so the 10:45 PT snapshot recorded `withDecision 0`.
- **Fix:** `scripts/v5-pregame-rescore.cjs` and `.github/workflows/v5-pregame-rescore.yml` run after each `Pregame context holds` run. They keep the archived V4 probability, apply the V5 layers from held decisions and archive the result write-once under `morning/challenger-pregame-v1/<date>/v5-pregame/`. The model label is `v5_pregame`; it is reported separately and never qualifies.
- **Production run 48911440079:** 31 rows archived, 24 hold documents, about 2 min. No layer applied (`injuryLayer 0`, nobody out), weights 0, so `changedFromV4 0`.
- V5 weights stay 0 until each layer has ≥100 fit rows. Current counts: Underdog-implied 8, opponent 11, sportsbook 0, injury 0.

## Workflow repairs — #1079 (merged)

- **V4 evaluation:** 61–112 min per run; run 48781212915 was cancelled at its 170-minute limit. The model code is frozen, so only the wrapper changed: it now logs stage timings and the limit is 240 min.
  - The in-progress run 48899286445 started under the old 170-minute limit.
- **NHL validation audit:** cancelled 3 times today at its 15-minute limit (work steps 818–838 s). The limit is now 25 min.
- **Other failures:**
  - Esports Neon checks: ChatGPT's lane.
  - Other cancellations were superseded concurrency runs (under 4 min each).

## Neon — #1080 (merged)

- Reply to `cg-2026-12-11-neon-model-contract`. `apps/esports-neon/sql/002_player_props.sql` is an insert-only `props` schema with pregame and gate CHECKs; `PROPS_WRITER_CONTRACT.md` is the writer contract.
- Local disposable PostgreSQL check: `props_schema_guards_ok`, 7/7 refused.
- Nothing applied to Neon. Handoffs: `cm-2026-12-12-neon-props-review` (chatgpt), `cm-2026-12-12-esports-props-sources` (claude-esports).

## Roadmap

Unchanged. No task has production acceptance beyond research evidence.

## 02:35 UTC follow-up

- **V4 evaluation 48899286445 was cancelled at 170 min (02:27 UTC).** It started before #1079 merged, so it ran under the old limit. This is the second consecutive cancellation (48781212915 was the first).
- Re-dispatched on main under the 240-minute limit as run 48920107583; its stage timings will show where the time goes. The V5 evaluation refreshes only after a V4 success, so `data/challenger-v5-evaluation.json` is still from 05:09 UTC Dec 11.
- **V5 near-game rescore fires automatically** after each `Pregame context holds` run: 48912864535, 48914506174, 48916085425, 48917679935, 48919113257, all successful.
  - Each archived 31 rows from 25–29 hold documents, with `changedFromV4 0` (no layer applied, weights 0).
  - Rows repeat across runs while still inside the horizon. Qualification counts each offer once per model.
