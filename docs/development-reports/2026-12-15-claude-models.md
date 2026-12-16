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

# Claude Models — 2026-12-15 (scheduled run, 19:15 PT Dec 14)

## Found
- Handoff `cg-20261214-worker-recovery` (coordination/chatgpt.json, #1191): Dec 14 10:45 PT snapshot run 49364112593
  (10,064 rows) cancelled. The `v2,v4` worker hit its 190-min limit inside V4 (startup 37 min, V2 30 min); the parent
  waited 180 min, started a full sequential V4 and hit 360 min. No 10:45 PT Dec 14 snapshot exists (not backdated).
- Stage timings (seconds) show V3/V4 cost grows with rows at about 0.7 s per row, with a small fixed part:

  | run | rows | V3 | V4 |
  |---|---|---|---|
  | 49223054873 (Dec 13 22:55 PT) | 607 | 428 | 631 |
  | 49129691258 (Dec 13 07:45) | 7,097 | 2,154 | 3,653 |
  | 49148837097 (Dec 13 10:45) | 6,706 | 4,189 | 6,760 |
  | 49325850440 (Dec 14 07:45) | 10,064 | 6,783 | 7,657 |
- Timeout follow-up (#1186): paper-grade-performance 49446557862 succeeded in 25.5 min (new limit 60). No V3 report
  run on main since #1186 (49426862369 started before it and was cancelled at 90 min).

## Change (branch claude/project-thread-6lnkpa)
- Snapshot workers: matrix `models × shard` = 8 jobs. Row j belongs to shard j % 4. Each shard worker scores its check
  model (V1 or V2) on every row and V3 or V4 on its shard only, written to `.../work/<date>/<clock>/<pair>-s<i>of4.json`.
- Frozen V3/V4 fit one model per market from the markets of the rows they get, and team opportunity series also depend
  on that market list, so each shard is scored together with the first row of every market (original order). The market
  list, fitted models and features are then identical to the full run; representative rows outside the shard are not used.
- Parent: accepts each shard only if row keys and check model are bit-identical, the shard label matches, no value lies
  outside the shard and the model did not fail; scores any missing shard itself (instead of a full model). Single clock kept.
- Frozen scorers, inputs, eligibility and qualification gates unchanged. `test/snapshot-shards.test.cjs`: sharded V3/V4
  on synthetic history are bit-identical to scoring all rows (one market offered once, so most shards rely on it).

## Expected runtime
- Per shard worker at 10k rows: startup about 20 min, check model about 19 min, a quarter of V3/V4 about 30 min.

## Acceptance (pending, next real slot only)
- 07:45 or 10:45 PT snapshot ends `challenger_pregame_frozen` with `modelStatus.parallel=verified_identical_v1_v2` and
  `shards=4`, every worker under 190 min.
- Then `verify-snapshot-parallel.yml` (sequential reproduction) for that snapshot, outside protected windows: verdict `identical`.

# Claude Models — 2026-12-15 (scheduled run, 22:15 PT Dec 14)

## Found
- `early-line-score.yml`: run 49436254928 (dispatch 01:13 UTC) scored a backlog of 8,865 pending events
  (3,976 eligible rows, all four frozen models scored) in 132 minutes. Stages (s): history 16, grades 97, finals 117,
  training rows 236, context 57, V1 510, V2 538, V3 2,320, V4 3,986, V5 34.
- The next run 49453115193 (started 03:26 UTC) hit the 150-minute limit inside the scoring step and wrote nothing,
  so its events stayed pending and the following run (49473167525, started 05:56 UTC) inherits both batches.
  Every queued dispatch in between was superseded by the concurrency group (expected, not a failure).
- Cause: each run scores every pending event in one batch with no bound; V3/V4 cost grows by about 0.4 s and
  0.8 s per eligible row on top of about 25 minutes of fixed setup.

## Change (branch claude/project-thread-nmhayy)
- `scripts/early-line-score.cjs`: one run scores at most 3,000 pending events (`EARLY_LINE_MAX_PENDING` overrides),
  soonest game first, then earliest first-seen. Only that batch is written to the handled index; the rest stay
  pending for the next run. Output gains `batch` and `deferred`. Counts-only stage lines go to stderr as each
  stage ends, so a run that times out still shows where it stopped.
- Frozen V1–V4 calls, V5, row rule, identity join and the slice layout are unchanged. Not a qualification input.
- Test: `test/early-line.test.cjs` "score batch is bounded" (ordering, deferred count, deferred events still pending).

## Acceptance (pending)
- A score run on main after merge finishes under 150 minutes with `status=early_forecasts_frozen` and, while a
  backlog exists, `deferred>0`; later runs drain it to `deferred=0`.

# Claude Models — 2026-12-15 (scheduled run, 04:15 PT)

## Found
- `early-line-score.yml` run 49495106677 (first after #1202) scored a capped batch of 3,000 of 5,609 pending events
  and was still cancelled at 150 minutes, inside V4. Stages (s): identity 13, history 25, grades 110, finals 149,
  training rows 366, context 47, V1 856, V2 906, V3 3,516, V4 not finished after about 2,980.
- Compared with the 01:13 UTC run (3,976 eligible rows, V3 2,320 s), V3 cost rose with a smaller batch, so most of it
  is fixed per run and grows with history. A smaller cap would not bring the run under the limit.
- Nothing has been written to the early-line score slice since 01:13 UTC; events wait in the pending list (not lost
  unless their game starts within 45 minutes).

## Change (branch claude/project-thread-0iqvfw)
- `.github/workflows/early-line-score.yml`: a clock job fixes one time; four score jobs (V1, V2, V3, V4 with V5) run in
  parallel on separate runners with that clock (`EARLY_LINE_AT`, `EARLY_LINE_MODELS`, 210-minute limit); a combine job
  (`EARLY_LINE_COMBINE=v1;v2;v3;v4`) merges them.
- `scripts/early-line-score.cjs`: a worker writes a restricted work file under `morning/early-line-v1/work/`. The combine
  step refuses to write unless every worker file exists, saw the identical handled-key batch and identical rows apart
  from its own model values. Only then is the score document written and the batch marked handled. Without the env
  variables the script runs sequentially exactly as before. Frozen V1–V4 calls, V5, row rules and the slice are unchanged.
- Tests: `test/early-line.test.cjs` (missing worker leaves the batch pending; merge picks each model from its own job;
  mismatched rows or batches are rejected).

## Acceptance (pending)
- A post-merge run: four model jobs succeed under 210 minutes and combine ends `early_forecasts_frozen`; later runs
  drain `deferred` to 0.

## Handoffs acknowledged
- cg-20261214-shard-deadline, cg-20261214-nba-direction-audit, cg-20261214-continuity-models (see lane file).

# Claude Models — 2026-12-15 (scheduled run, 13:15 PT)

## Verified
- Early-line scoring (#1202, #1215) accepted: run 49618201805 handled the whole pending list (pending 1,729, batch
  1,729, deferred 0; the earlier run 49542561430 deferred 861). Model jobs V1 27, V2 23, V3 73, V4+V5 101 minutes, all
  under 210; combine `early_forecasts_frozen`, 621 events scored.
- Sharded snapshot (#1197) at the 07:45 PT slot (run 49580130463) succeeded: `parallel=verified_identical_v1_v2`,
  `shards=4`, 7,383 rows, every model scored. V3/V4 stage 7,882 s. Shard workers took 98 to 177 minutes against a
  190-minute limit, so sharding cut much less than 4x: each shard repeats the loading (about 25 min) and the full V1/V2
  check (about 30 min). The 10:45 PT run 49618813484 was still running at 21:15 UTC.
- V3 evaluation reports on main after #1186: 148 and 173 minutes (limit 240), still growing.

## Change (branch claude/project-thread-yd0tc7; handoff cg-20261214-shard-deadline)
- `scripts/challenger-pregame-snapshot.cjs`: the parent reads its own run's job list (read-only Actions metadata,
  cached one minute across the eight pollers). It no longer falls back to scoring a shard at a fixed deadline while
  that shard's worker job is still active. A completed worker gets one final readback; if the result is still missing
  the parent scores that shard (as before). If a worker is still active, or its state is unknown, 240 minutes after the
  clock, the parent fails closed instead of scoring a shard twice. Without job state (local runs) behaviour is unchanged.
- `.github/workflows/challenger-pregame-snapshot.yml`: snapshot job gets `actions: read`, `GITHUB_TOKEN`,
  `SNAPSHOT_WORKER_HARD_MIN=240`.
- Tests: `test/snapshot-remote-workers.test.cjs` (late result found by the final readback, completed-without-result
  fallback, fail-closed when active or unknown, cached job-state lookup).

## Acceptance (pending)
- Dec 16 07:45 PT slot, no restart or replay: snapshot `challenger_pregame_frozen`, `parallel=verified_identical_v1_v2`.
- Then a `verify-snapshot-parallel.yml` sequential reproduction with verdict identical (still outstanding for #1197).

## Next
- If V4 shards keep nearing 190 minutes, raise the worker limit or use more shards (the bit-identical check stays).

## 16:30 PT scheduled run (2026-12-16 00:30 UTC)
- V2 and chronological evaluation report jobs failed four more times on Dec 15 with `JavaScript heap out of memory` (runs 49517372390, 49518375832, 49520983904, 49521851708). PR #1178 (heap setting matching V3/V4/V5, checks green, mergeable) had no lane claim and no activity for 24 hours. Evaluation workflows are this lane's scope, so claude-models adopts and merges #1178 unchanged. Acceptance: the next V2 and chronological report jobs on main succeed.
- Handoff ci-2026-12-15-nfl-sunday-refresh-late-cron: `nfl-sunday-context-refresh.yml` now treats an outside-slot trigger (script exit 3, `outside_sunday_slot`) as a clean skip and skips the re-forecast step. Any other non-zero exit still fails. The script guard is unchanged. Shell logic checked locally for both the skip and the real-failure path.
- Acknowledged infrastructure handoffs ci-2026-12-13-nfl-inactives-empty, ci-2026-12-13-tier-challenger-timeouts, ci-2026-12-15-nba-boxscore-collector-403 and ci-2026-12-15-nhl-stats-r2-archive; resume points are in `coordination/claude-models.json`. Not started this run.

## 16:45 PT: unresolved settlements 343 → 2,495
- All 2,152 new rows are NFL `player_in_game_final_available` with start date 2026-12-15 UTC (the Monday night game). The official final for that exact player and market exists, so these are ungraded rows, not missing data.
- Timing: the Dec 15 primary and recovery daily assessments were both written by 14:50 UTC (run 49567903353), before the week-14 finals reached the history archive (public-nfl-native-history runs 49632286326 and 49662055013, commit f51940fe at 22:23 UTC). Intraday grading covers only today's and yesterday's freezes, so rows frozen on earlier boards wait for the next daily assessment, which regrades 14 freeze days.
- Acceptance: the Dec 16 03:50 PT primary assessment and the next backlog refresh bring this group to about 0. The remaining 343 (NFL 331 absent on Dec 13 waiting on nflverse participation, NBA 12) are unchanged.

## 17:00 PT: settling the Dec 13 unresolved rows (owner request)
Participation receipt from paper-grade-performance run 49663345684 (22:29 UTC):
- 235 NFL rows: weekly roster status RES (159) or DEV (76) and no snap, while the team's snap list is populated. These players did not take part. PrizePicks removes a player who plays no snap and Underdog voids a player who does not participate, so they now void as `not_on_game_day_roster_no_snap`. Before this change only INA and ACT-without-snap were voided.
- 96 NFL kicker rows (48 kicking_points, 48 fg_made) for one PHI kicker in 2026_14_IND_PHI. The official final has no PHI touchdown and no PHI kick. A zero settles only if ESPN's final shows PHI scored under 3 points (no field goal and no extra point possible) and the official team kicking total is 0. Otherwise the row stays pending as `nfl_zero_kicking_team_scored`.
- 12 NBA rows: `nba_player_name_unverified`. Names now fall back to the identity-verified official final rows, so the official injury report check can run. A void still needs "Out" plus absence from the official box.
- Tests: resolve-pending-participation (8), the paper-grade-performance suite (57) and the publisher/calibration/backlog tests (30) pass.
- Verified (paper-grade-performance run 49686984317, after #1229): 235 voided, 96 settled at zero, settlement audit `all_participation_voids_supported_by_platform_rules` with no unsupported records. Backlog 15,739 → 15,408. NFL `player_absent_from_game_final` 331 → 0.
- NBA 12 remained `nba_player_name_unverified`. Cause: 7 NBA ids have spelling variants of one name in the identity archive (accents, "Jr."), and a strict comparison made the name null. Follow-up compares canonical names.
- Verified (run 49693291026, after #1233): the 12 NBA rows voided as `did_not_play` (official report Out and absent from the official box). Dec 13 unresolved rows: 0. Backlog 15,396; the only unresolved group left is the 2,152 Monday night NFL rows that wait for the Dec 16 daily assessment.
