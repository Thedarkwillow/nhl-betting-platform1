# Claude Models — 2026-12-16

## 06:30 UTC scheduled run

- **#1178 (evaluation heap) acceptance.** Chronological evaluation schedule run 49688962380 succeeded (33 min) after the merge: accepted. The V2 report (run 49693953712) no longer runs out of memory but was cancelled by its 45-minute job limit.
- **Cause.** V2 report job durations on main grew steadily with graded history: 11, 17, 20, 27, 30, 37 and 42 minutes (Dec 10–13 successes). The heap fix let the job run to completion length, which now exceeds 45 minutes.
- **Fix.** `.github/workflows/challenger-v2-evaluation.yml` report `timeout-minutes` 45 → 180, matching the headroom given to V3/V4 (240). Workflow-only; no change to frozen source, models, predictions or gates. Workflow safety and V2/V5 workflow tests pass locally (14/14).
- **Acceptance.** Next `workflow_run` V2 report on main succeeds under 180 minutes. If it approaches ~150 minutes, propose caching outside frozen `src/`.
- **Still pending (unchanged):** #1220 shard-deadline gate at the Dec 16 07:45 PT snapshot; NFL Monday-night 2,152 unresolved rows at the Dec 16 03:50 PT primary grade; #1224 late Sunday cron skip at the next Monday UTC fire.

## 09:30 UTC (01:30 PT) scheduled run: V4 evaluation report runtime

- Finding: `challenger-v4-evaluation.yml` report job was cancelled at its 240-min limit on every full run since Dec 14
  (49282794762, 49425297263, 49545831467, 49721747382). Last full report: Dec 13 12:55 UTC (run 49112179200, 237 min).
- Stage timings from job logs: read_grades 139 s (1,266,986 graded rows, 59 docs), finals 117 s, special teams 46 s,
  NBA context 36 s, NFL context 16 s; the evaluate stage took 12,612 s on Dec 12 and 13,911 s on Dec 13 and now exceeds 14,000 s.
- The evaluate stage is frozen code (src/challenger-v4-evaluation.cjs plus frozen V1-V4 modules), so the repair is workflow-only:
  timeout 240 -> 355 min and a step that holds the publish push until any protected capture window has ended.
- Acceptance: the next workflow_run V4 report on main completes and publishes outside protected windows.
- Outstanding: evaluate time grows with graded history; within about a week it may pass 355 min. A durable fix splits the
  development and reserve evaluations into separate jobs, which needs a non-frozen wrapper or an owner decision.
- Still pending from earlier runs: V2 report acceptance under 180 min (#1237), Dec 16 07:45 PT snapshot shard acceptance (#1220).

## 12:20 UTC run (04:20 PT): settlement documents over the 256 MB read guard

- Handoff `ci-2026-12-16-paper-cal-read-failures` (claude-infrastructure) acknowledged.
- Read-only size probe (temporary branch-push workflow, removed before the PR): daily settlement documents in
  `morning/paper-cal-v1/assessments/` retain every earlier grade and grew 0.4 MB (Dec 6), 47.5 MB (Dec 10), 174 MB
  (Dec 13), 244 MB (Dec 15) to **276.6 MB (Dec 16 primary)**. Intraday documents are at most 67.8 MB.
- Sequence: the 08:59 UTC scheduled grade run wrote the Dec 16 primary, its immutable readback failed on the 256 MB
  guard and the job hit its 10-minute limit. Every later reader of that key failed (early-line score `r2_object_too_large`;
  challenger v2/v3, chronological, paper grade summary and the 09:20/09:22/09:40 grade dispatches). No Dec 16 recovery exists.
- Repair (branch `claude/project-thread-9jkizo`): `src/settlement-archive.cjs` reads a settlement document over the guard as
  32 MB signed byte ranges (`archive.readRange`, at most 64 MB per call) and parses the grades array one row at a time.
  Parsed result and sha256 equal a whole-object read; any other layout, truncation or a document over 1.5 GB fails closed.
  `archive.read()` keeps its 256 MB guard. Writers build identical bytes row by row and verify large writes by ranged
  readback. All seven settlement readers use it. Tests: `test/settlement-archive.test.cjs` plus 17 related files, 121 pass.
- Acceptance: next grade run writes the Dec 16 recovery with a verified readback; the failing readers succeed again.
- Follow-up (durable): documents still grow without bound and readers re-read every daily document in their lookback
  (V4 evaluation read 1.27M graded rows). Readers should take only the newest daily or recovery document plus later
  intraday documents, or the writer should stop carrying grades past its lookback.

## 21:15 UTC (13:15 PT) run: 07:45 PT snapshot V4 shards past 190 min

- Acceptance: **#1237 accepted** (V2 report run 49847104046 succeeded in 70 min under the 180-min limit). #1239 V4 report
  and V3 report after 12:30 UTC finished in about 1 min (49863357064, 49862757576); full-length acceptance still open.
- Finding: the Dec 16 07:45 PT snapshot (run 49836902786) lost two V4 shard workers (v2,v4 shards 0 and 1) to the
  190-min job limit at 18:58 UTC; the parent then started sequential V4 re-scoring of both shards, which cannot finish
  before its 360-min limit (~21:48 UTC). Because that run was still active, the 10:45 PT slot was never dispatched.
- Stage timings (worker logs, counts only): setup 25 min (index_and_training_rows 17-23 min), V2 check 20-23 min,
  V4 shard 95-120 min (5,671 s and 7,205 s on the shards that finished). Dec 15 V4 shards took 5,566-7,903 s on 7,383
  rows and 5,615-7,007 s on 14,198 rows: shard cost does not fall with rows, because every shard fits every market
  from history (frozen V4). Row sharding gives no V4 speed-up; cost grows with graded history.
- Repair (branch `claude/project-thread-8qvr6u`): worker limit 190 -> 300 min, parent hard wait 240 -> 310 min, and a
  new `SNAPSHOT_FALLBACK_LAST_MIN=180`: past 180 min after the clock a missing model or shard is left null and the
  verified rest is frozen (status `..._rest_unscored`, `status.unscored`), instead of the parent timing out with no
  snapshot. No frozen source, scorer, prediction or gate changed. Tests: 44 pass (snapshot shards/workers/holds/verify
  plus workflow safety).
- Acceptance: Dec 17 07:45 PT snapshot completes with shards=4 and every worker accepted (or a labelled partial).
- Outstanding (needs a design or owner decision): V4 per-run cost grows daily and a 07:45 run now lasts 3-5 h, so the
  Cloudflare tick skips the 10:45 slot while it is active. Durable options: market-level V4 sharding with a
  bit-identical check (team series depend on the market list, so needs proof), or a dated V4 fit cache outside frozen
  `src/`. Handoff to claude-infrastructure: snapshotTick could queue the 10:45 dispatch instead of skipping.

## Dec 17 00:30 UTC run: morning evidence audit heap OOM (ci-2026-12-16-morning-audit-oom)

- Run 49919807854 (scheduled 09:45 PT, fired 22:22 UTC): attempt 1 verified 11/12 slots (NBA Underdog 06 R2 TimeoutError); attempt 2 died at the 4 GB heap after 168 s.
- Cause: the audit ran all six platform/sport scopes in parallel and loaded the full multi-sport `history(ROOT, at, {context: true})` (1,765,629 rows, ~1.4 GB heap, 13 s) once per board time, so up to six full copies were live. CPU contention from those loads also stalls the event loop, a likely cause of the 25 s R2 read timeout in attempt 1.
- Fix (branch claude/project-thread-3w4saz): scopes run one at a time; history is loaded per sport (`history(..., {sport})`), which is byte-identical to filtering the full history (sha256 match for NBA 908,292, NHL 605,262 and NFL 252,075 rows at 2026-12-16T14:00Z) and takes 1–3 s; identities stay cached per board time (cap 2). Job timeout 12 → 20 min as headroom for serial scopes. No change to evaluation, outputs, archive reads or heap limit.
- Tests: new test asserts at most one history load is live and history is requested by sport (fails on old code); 48 pass across the audit, identity, calibration and research suites; workflow safety suites pass.
- Acceptance: the push run on main and the next scheduled audit verify all 12 slots with no OOM.
