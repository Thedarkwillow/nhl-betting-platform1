# 2026-12-10 — Claude lane: models (V1–V5, tiers), grading, esports binding

Lane owner: Claude session. Discord delivery, intraday collection, approval-artifact core, pregame context loaders and the
roadmap restructure (#999) belong to the other session and are not duplicated here. Evidence only: no checklist item is
checked off from this report.

## Verified (production runs)

| Item | Task | PR | Run | Result |
|---|---|---|---|---|
| Restricted archive read cap 40 MB → 256 MB | RP-PAPER-DAILY-GRADE-65, RP-124 | [#987](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/987) | [48512053853](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48512053853) | Daily settlement archives had outgrown 40 MB (`r2_object_too_large`), which stopped the grading summary and V5. Grading rerun succeeded and published model qualification. Not a frozen-V4 file; V4 revision unchanged. |
| Failure diagnostics (data-free reason + code location) | ops | [#986](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/986), [#988](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/988) | — | V5 wrapper and workflow supervisor no longer fail silently. The supervisor fix has not been exercised by a failure yet. |
| V4 evaluation | RP-CHALLENGER-V4-RESERVE-123 | (#976 retry) | [48499674980](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48499674980) | Reserve `awaiting_first_graded_reserve_slate` (opens 2026-12-10). Development holdout: 363 rows, 2 slates, V4 − V3 Brier −0.00067 (95% CI −0.0010 to −0.0003). Below the 10-slate/300-row gate; no improvement claimed. |
| V5 name → ID fallback | RP-CHALLENGER-V5-124 | [#989](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/989) | [48523074615](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48523074615) | Official NBA report names mapped: 130 → 892 of 1,212 (130 roster, 762 verified official final history before tip-off). Holdout NBA rows: 187 teammate-out, 168 joint, 182 opponent-out. Only 19 rows get a measurable redistribution shift and 11 an opponent shift, so all weights are 0 (fit needs 100 rows) and V5 = V4 (Brier 0.2494, 178 rows, 1 slate). |
| Goblin / alternate tiers, frozen V1–V4 | RP-GOBLIN-PROBABILITY-129 | (#973) | [48499679489](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48499679489) | Development only, 1–2 slates. Goblin: 307 scored rows, Higher 60.9% (55.4–66.2%); NHL Goblin 176 rows, Higher 65.9% (58.6–72.5%). Brier on 176 rows: V1 0.2220, V2 0.2215, historical 0.2309, V4 0.2380, V3 0.2424. Underdog alternates (360 rows): V2 0.2438 best vs historical 0.2516. Not validated; no recommendations. |

### Official NBA report status → missed-game rates (690 report/box pairs, run 48523074615)

Out 99.6% (n=523) · Questionable 37% (n=25) · Available 14.5% (n=108) · Probable 64% (n=9; too small, may include identity mismatches).

## Merged, awaiting first production evidence

- **V5 live pregame scoring** ([#994](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/994), RP-124). The 07:45/10:45 PT snapshot records V5 per offer and its pregame inputs: context-hold decision clock, status, teammates and opponents out, and layer probabilities. Layer code is shared with the evaluation. V5 abstains when a player is ruled out pregame. With weights at 0, V5 = V4. First run 2026-12-10 07:45 PT.
- **Tier coverage funnel and V5 column** ([#995](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/995), RP-129). Per sport and market: unique decided pregame offers → prior player history → incumbent probability. V5 is scored on identical tier rows. Next tier-research run is scheduled after 10:40 PT (about 2 hours; it would otherwise publish inside the capture window).
- **Dota 2 same-name opponents** ([#996](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/996), RP-ESPORTS-BINDING-90). A binding is made only when exactly one same-name OpenDota team played within the 90 days before the offer. Verification dispatch [48536577427](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48536577427) found no Dec 10 Underdog esports board yet (`no_underdog_dota2_board`). Re-run after the 06:00/09:00 captures.
- **Participation resolver, official NBA box fallback** ([#1001](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1001), RP-PENDING-BACKLOG-128). The last NBA pending row (Nov 29 game) stopped at `nba_reconciled_game_not_collected`: its ESPN box is uncollected or quarantined, so the official report was never checked. Now the complete committed official box plus an Out listing on the official pregame report means void. Otherwise the row stays pending with an explicit reason. Absence from the box alone never decides.

## Open findings

- **Goblin denominator.** The 30,365 "graded Goblin rows" are counted across the daily, recovery and up to 48 intraday settlement documents per day, so the same offer is counted many times. Dedup now happens before coverage (#991 unique counts plus the #995 funnel). Confirm on the next tier run.
- **Esports binding** (manifest [48438785569](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48438785569)):
  - CS2: 57 of 166 bound. 107 are `noEvent`: the matchup is absent from BreakingPoint's upcoming list. CS2 grading still has no valid independent stats source.
  - Dota 2: 20 of 40 bound. 16 `ambiguousOpponent` (#996) and 4 `noPro`. 10 of the bound offers had started before forecasting.
- **Handoff (scheduler owner):** the binding manifest is dispatch-only (last run 16:20 PT Dec 9). It should run after each partner esports collection.
- **Pending backlog (before the 03:50 grading):** 744 NHL rows from Dec 9 games (`nhl_dressed_market_not_settled`), 7,426 NFL and 520 NBA future events, 1 NBA row (see #1001).
- **V5 layer coverage** is limited by `withoutTeammate.n ≥ 3` and `own ≥ 10` games for redistribution, and by `opponent games ≥ 10, without ≥ 3` for opponent effects. Thresholds stay unchanged.

## Proposed new tasks (unchecked; for the checklist owner to add)

- [ ] **RP-V5-LAYER-COVERAGE** (RP-124). Increase injury-redistribution and opponent-adjustment coverage without lowering validation:
  - Per-row reasons a layer is unavailable (counts by sport and market).
  - Extend the history window for with/without splits.
  - NHL/NFL redistribution from archived pregame decisions.
  - Acceptance: ≥ 100 fit rows per layer on earlier slates, weights fitted on genuinely pregame inputs only.
- [ ] **RP-ESPORTS-BINDING-CADENCE** (RP-90). The binding manifest runs after each partner esports collection, so bound offers are forecast before they start. Acceptance: zero bound offers skipped as `alreadyStarted` on a production day.
- [ ] **RP-GOBLIN-FEATURE-RECOVERY** (RP-129). For each sport and market in the #995 funnel, recover missing prior-player history from permitted official finals so unique Goblin offers become scorable. Acceptance: published funnel shows the incumbent-probability share per market before and after.

## 05:15 PT update — grading of the Dec 9 NHL slate (RP-PENDING-BACKLOG-128, RP-PAPER-DAILY-GRADE-65)

- **NBA backlog row resolved.** After #1001, run [48544068480](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48544068480) voided the Nov 29 row (`NBA:void_did_not_play`). Evidence: absent from the complete official box and listed Out on the official pregame report. The NBA pending backlog now has only future events.
- **Dec 9 NHL finals archived** by run [48548811293](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48548811293): 3 expected finals, 3 new games, 78 rows, `complete: true`. History contains all six NHL markets for 71 players.
- **744 NHL rows still pending (`player_in_game_market_missing`)** in backlog run 48551592047.
  - Cause: the daily grading has one immutable primary assessment and one recovery assessment. Today the primary (01:20 PT dispatch, run 48513464725) and the recovery (my 04:17 PT manual dispatch, run [48543918096](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48543918096)) were both written before the finals existed. The 05:00 PT grade (48551432829) found both slots used.
  - Intraday grading (48550821997) only covers same-day freezes: 0 rows.
  - No data is lost. Tomorrow's 03:50 PT primary regrades 14 days of freezes against the latest finals and replaces pending outcomes with resolved ones. Verify on Dec 11.
- **Ordering gap.** The finals collector (`independent-traditional-history-validation.yml`) only archives the previous Pacific day, and its first scheduled run after midnight is 04:42 PT, after the 03:50 PT grade. On Dec 9 it worked only because an ~00:06 PT dispatch archived finals; today no dispatch ran between 23:55 and 04:44 PT, and the 03:50 scheduled grade did not start on time.
- **Lesson (this lane):** never dispatch `mode=grade` manually before the previous night's finals are archived; it consumes an immutable slot.

Handoff `cm-2026-12-10-finals-before-grade` → chatgpt (scheduler/automation owner): ensure one finals-collector run between 00:10 and 03:30 PT, before the 03:50 grade, and alert if the 03:50 grade has not started by 04:05 PT. Acceptance: on 3 consecutive days the primary assessment resolves the previous night's NHL/NBA rows (no `player_in_game_market_missing` for completed games).

## 10:45 PT morning report (Claude models lane)

### Captures (read-only verification)
- **06:00 and 09:00 freezes:** 10 of 12 lanes immutable and verified in each slot (runs 48563870612, [48601285426](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48601285426)). This covers NHL and NFL PrizePicks (standard and all-tier) and Underdog NBA, NHL and NFL (scheduled and all-tier). The two NBA PrizePicks lanes are `freeze_unavailable: unverified_source_or_context`. Dec 9 showed the same state: by policy, NBA PrizePicks comes only from the Odds API (#968), so it is not a new failure.
- **Readiness** (05:25: 48556120553; 08:25: 48592564684): NHL and NFL ready. Replaying the 06:00 board against current identity, NHL matched 1,283 of 1,447 rows and NFL 3,107 of 3,300. NBA was not ready: 1,341 of 1,677 matched (80%), with 120 `identity_event_not_matched` (the same 120 before and after the capture), 175 roster-field conflicts and 41 players not matched; one scheduled game 36 hours out has no identity.
- **Sportsbook pre-capture** (05:35: 48557992866; 08:35: 48594660503): 21 credits used against a 21-credit budget in each slot, 15,242 credits remaining after 08:35. The 08:35 slot archived 1,321 rows from 21 events. NFL got only 1 of 15 events priced because the budget ran out.

### Grading
- Backlog at 18:07Z: 15,776 pending, of which 15,032 are future events and 744 are `unresolved_settlement`. The 744 are Dec 9 NHL rows whose finals are archived; the Dec 11 03:50 primary assessment will settle them (see 05:15 update). The NBA historical backlog is clear.

### Models: prospective vs retrospective
- **Prospective (counts toward qualification):** none yet. `data/model-qualification.json` (18:09Z) shows `snapshots: 0, qualifiedSlices: 0`. Qualification uses only predictions archived before games, and the challenger pregame snapshot has never completed.
  - The 10:45 PT scheduled run had not started; first manual run 48585964362 (07:54 PT) was cancelled at the 120-minute timeout.
  - [#1021](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1021) raises the timeout to 330 minutes and adds stage timings. Rows starting within 15 minutes of completion are still dropped.
  - Rerun [48621218465](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48621218465) is in progress. It is the gate for any model, V1–V5, becoming eligible.
- **Retrospective (development, never counted toward qualification):** V4 − V3 Brier −0.00067 (363 rows, 2 slates). V5 = V4 (all layer weights 0). Goblin and tier results are in the 02:30 section. Tier rerun [48621307784](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48621307784) (with the #995 funnel and the V5 column) is in progress.

### Other lanes (observed; not changed here)
- Mobile verification still fails on "player profiles list empty" (17:20, 17:30, 17:50).
- Multisport intake runs since 09:47 are cancelled, so the 8 MB publish-cap failure is not resolved.
- The supervisor `r2_invalid_key` handoff is open. `coordination/chatgpt.json` has no claims or acknowledgements yet.
- Esports acknowledged the binding handoff.
- Private Underdog Discord delivery reported `already_claimed` (deduplicated) at 07:15.

### Blockers
1. Challenger pregame snapshot completion (this lane; #1021 rerun in progress).
2. Three ChatGPT-lane handoffs open: supervisor key, multisport publish cap, mobile player profiles.
3. Finals-before-grade scheduling (ChatGPT lane).
4. NBA identity: 120 rows with no event match and 175 roster-field conflicts on the 06:00 board (identity loaders, ChatGPT lane).

### Checklist status
No master-roadmap item is checked off. Each needs production evidence that does not exist yet: a completed pregame snapshot, settled NHL rows and qualified slices.

## 11:55 PT update — snapshot profiling, NBA identity, sportsbook credits

### Snapshot runtime (RP-124 / RP-123), outputs unchanged
- **Profile:** `history()` (called about 46 times per snapshot by `finalsAsOfEachFreeze`, one call per freeze day) took about 35 s per call. 27 s of that was spawning one `git show` process per archived final file.
- **Fix** ([#1026](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1026), merged): one `git cat-file --batch` per commit, raw bytes cached per (root, HEAD, sport), re-parsed on every call.
  - Output is byte-identical (SHA-256 of 326,653 values).
  - Per-call time 35 s → about 4–5 s, so this stage drops from about 27 min to about 4 min per snapshot.
  - Not a frozen path; the 330-minute timeout from #1021 remains temporary until a timed production run confirms the new duration.
- Rerun 48621218465 started before #1026 merged, so it still uses the old reader. Its stage timings (from #1021) will show the remaining bottlenecks.

### NBA identity (06:00 board: 120 no-event rows, 175 roster conflicts)
- Diagnoses [48628646702](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48628646702) (identity path) and [48629738619](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48629738619) (miss breakdown) found the following.
- **120 `identity_event_not_matched` rows:** all are one Dec 11 game 35 h ahead, which has no official nba.com ID. The cause: one cdn.nba.com 403 aborted a whole date's official schedule collection (`nba_preview_unavailable`, `nba_official_schedule_unmatched: 1`).
  - Fix [#1027](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1027) (merged): retry 403/429/5xx once, and exclude only the failing game rather than the date. Verification requirements are unchanged.
  - Verify at the next 05:25 readiness run.
- 19 more NBA rows have no matching team pair; still to investigate.
- **Roster-field conflicts:** all position-only, with zero jersey conflicts.
  - NBA (156): C→F 63, SF→G 59, SG→F 18, PF→C 11, PF→G 5.
  - NHL (157): LW→C 88, RW→C 36, RW→LW 19, C→RW 8, LW→RW 6.
  - The identity rule (`assets/current-prop-research.js`) accepts adjacent position labels only with an exact jersey match on both sides, and these rows have no jersey match available.
  - Accepting them would weaken an identity safeguard (name + team + adjacent position, with no second confirmation), so this is left for the owner to decide. No change made.

### Sportsbook credit allocation (no spend change)
- **Budget per slot:** `floor((balance − 2,000 reserve − (remaining DFS slots + 1) × 280) / remaining slots)`, capped at 60. That came to 21 per slot today; the reserve and the full DFS allotment are protected. Observed: 15,543 → 15,242 between the 05:35 and 08:35 runs, which is 280 DFS + 21 sportsbook.
- **Allocation:** 1 credit per event-market, round-robin, today's games first. 21 credits therefore buy only market 1 per event: NBA points, NHL shots on goal. The 09 slot re-buys the same event-market pairs, and NFL Sunday games get 1 market on Thursday.
- **Evidence gap:** discrepancy research (19:40Z) shows 0 of 1,795 graded standard rows with any sportsbook quote. Expected: pre-capture started Dec 10, and those games grade tonight.
- **Candidate changes, same spend:** to evaluate after tonight's grading gives match rates by market, not applied yet.
  1. Weight market choice by the previous slot's frozen offer mix per sport.
  2. Have the 09 slot buy the next market rather than repeat the 06 slot.
  3. Price NFL only within about 24 h of kickoff.

## 13:50 PT update — Goblin results, snapshot timing, parallel scoring

### Goblin and alternate tiers on identical offers (run [48621307784](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48621307784), published 18:53Z)
- **Coverage after deduplication:** every unique decided offer is scorable. Goblin 307 unique offers → 307 with prior player history → 307 with an incumbent probability. Demon (1,692) and Underdog alternates (697) are also 100%.
  - The earlier 30,365 Goblin count was the same offers repeated across settlement documents, not missing features. RP-GOBLIN-FEATURE-RECOVERY (proposed) has no gap to recover for scored markets.
  - The constraint is time: all-tier lanes have 2 graded slates.
- **Goblin markets:** NHL shots on goal 150, NHL points 54, NFL receiving yards 28, receptions 16, rushing yards 13, passing yards 11, rushing attempts 7, NHL assists 6.
- **Post-freeze holdout,** recomputed from graded rows for offers after each model's freeze date. This is **not** an archived pregame prediction and does not count toward qualification. 1 slate each.

| Tier (rows) | V1 | V2 | V3 | V4 | V5 | Historical |
|---|---|---|---|---|---|---|
| Goblin (176) Brier / ECE | 0.2222 / 7.0% | **0.2218 / 4.3%** | 0.2421 / 8.0% | 0.2378 / 12.8% | = V4 | 0.2309 / 7.0% |
| Demon (1,223) | 0.1447 / 3.6% | **0.1440 / 3.4%** | 0.2097 / 22.3% | 0.1955 / 19.9% | = V4 | 0.1478 / 0.8% |
| Underdog alternates (360) | 0.2455 | 0.2441 | 0.2449 | **0.2438** | = V4 | 0.2516 |

  Goblin Higher hit rates: V1 63.1%, V2 62.5%, historical 57.4%.
- **Genuine pregame predictions:** none archived yet (the snapshot has not completed; see below). `data/model-qualification.json` therefore counts 0 snapshots and 0 qualified slices.

### Challenger pregame snapshot
- Rerun 48621218465 started before #1026. I cancelled it at 2 h 40 m to read its stage timings; it had written nothing, since writes happen only at the end.

| Stage | Seconds |
|---|---|
| read_frozen_rows | 9 |
| read_grades | 37 |
| finals_as_of | 633 |
| index_and_training_rows | 504 |
| context_load | 28 |
| score_v1 | 534 |
| score_v2 | 562 |
| score_v3 | 3,619 |
| score_v4 | >3,600 (unfinished) |

- [#1026](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1026) cuts finals_as_of to about 2 min.
- [#1030](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1030) scores V3 and V4 in parallel worker processes, with the parent's fixed clock:
  - Results are accepted only when each worker's row keys and its V1/V2 outputs are bit-identical to the parent's. Otherwise, or on any worker failure, scoring falls back to the original sequential path.
  - Workers never write to the archive. A static check found that the frozen apply steps write only their own output keys.
- Run [48654720120](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48654720120) dispatched 13:44 PT. Expected about 80 min if the parallel results are accepted.
- **Scheduling:** neither the 07:45 nor the 10:45 PT cron (timezone-keyed) produced a run today; GitHub was returning 503s. Handoff `cm-2026-12-10-snapshot-backup-dispatch` → chatgpt: add the snapshot to the Cloudflare scheduler at 07:45 and 10:45 PT as backup, since the concurrency group serializes duplicates.
- The 330-minute timeout stays temporary: lower it after two timed production runs.

### Blocked action (for the owner)
- Resetting my local checkout to `origin/main` (`git reset --hard`) was blocked by a safety check. I read the published file read-only with `git show origin/main:<file>` instead. Nothing depends on the reset.

## 15:10 PT update — parallel snapshot attempt, PR #1028 review, verification tooling

- **Same-runner parallel scoring failed safely.** Run [48654720120](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48654720120) (#1030) lost its hosted runner after 62 min. The annotation says the runner lost communication (CPU/memory starvation): three processes, each allowed a 12 GB heap, on one 16 GB runner. No logs exist, and nothing was written (writes happen only at the end).
  - [#1036](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1036) makes same-runner parallelism opt-in.
  - Sequential run [48667347606](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48667347606) started 14:56 PT, expected to finish about 17:10 PT. Rows starting within 15 min of completion are dropped, so only later games are archived.
- **Multi-runner design** ([#1037](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1037)):
  - A clock job fixes the snapshot clock.
  - A worker matrix (V1+V3, V2+V4) scores on separate 16 GB runners and writes write-once to the restricted key `morning/challenger-pregame-v1/work/<date>/<clock>/<models>.json`.
  - The snapshot job scores V1/V2, polls for the workers (deadline 150 min), and accepts V3/V4 only when row keys and the workers' V1/V2 values are bit-identical to its own. Otherwise it scores sequentially.
  - The fallback and the 330-min timeout stay until two successful timed runs.
- **Verification tooling** ([#1034](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1034), merged):
  - Stage marks report peak RSS per process.
  - `verify-snapshot-parallel.yml` re-runs V1–V4 sequentially at an archived snapshot's own clock without writing to the archive, and compares every archived prediction (counts only). Archive readback is covered because the verifier reads the archived document back by its digest-checked index.
- **PR #1028 review** ([comment](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1028#issuecomment-7602385111)): compatible with #1026 and #1030.
  - `history()` SHA-256 is identical to main on three clocks, and calls drop to 1.9–3.9 s.
  - The roster jersey change meets the owner's condition: jerseys come from official roster sources, and name, team and event roster membership are still required. A neighbouring position label matches only with an exact jersey; jersey conflicts still reject.
  - The PR is still a draft from the esports session, so it is left for its author to mark ready.
- **Pre-existing finding:** `history()` returns 0 values for clocks before about late November on main too, because archive documents were observed after those clocks. Training rows for older grades therefore have no as-of finals. This is consistent across frozen models; to investigate in the evaluation lane.

## 18:50 PT update — first genuine pregame snapshot archived; scheduling root cause

### Sequential snapshot run [48667347606](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48667347606): success, the first genuine prospective archive
- Clock 14:55 PT, completed about 18:33 PT; total 3 h 37 m.

| Stage | Seconds | Peak RSS |
|---|---|---|
| read_frozen_rows | 12 | 214 MB |
| read_grades | 50 | 1.1 GB |
| finals_as_of (after #1026; was 633) | 132 | 3.1 GB |
| index_and_training_rows | 562 | |
| context_load | 36 | |
| score_v1 | 583 | 7.5 GB |
| score_v2 | 593 | 8.0 GB |
| score_v3 | 3,940 | |
| score_v4 | 6,889 | 8.0 GB |
| v5 | 2 | |

- 14,639 open eligible rows. **8,436 predictions archived:**

| Tier | Rows |
|---|---|
| PrizePicks Demon | 3,573 |
| PrizePicks Goblin | 2,276 |
| Underdog standard | 949 |
| Underdog native_variant (alternates) | 906 |
| PrizePicks standard | 732 |

  Rows whose games started before completion + 15 min were dropped by the existing guard. All four frozen models were scored on every scored row (`scoredAll` = `scoredAny` per market).
- V5 had **no live inputs** (`decisionDocs: 0`), so V5 = V4 here; see the scheduling finding below.
- These are **prospective** predictions. They count toward qualification only after grading, and only through `data/model-qualification.json`, which reads only archived snapshots.

### Root cause: new workflows never run on their cron in this repo
- Workflows created Dec 9–10 have **0 `schedule` events ever**: `context-holds.yml` (0 of 11 runs), `challenger-pregame-snapshot.yml` (0 of 4), `challenger-v5-evaluation.yml` (0 of 23), `tier-challenger-research.yml` (0 of 22), `sportsbook-precapture-prices.yml` (0 of 3). Older workflows do fire: 204 scheduled runs repo-wide on Dec 10.
- Consequences:
  - no 07:45/10:45 snapshots;
  - no context holds between 10:05 and 18:50 (so no V5 inputs);
  - V5 and tier evaluations ran only when dispatched by hand.
- Interim: holds dispatched by hand at 18:36 ([48699419300](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48699419300): 2,728 decisions, 606 held, 320 availability risk).
- Handoff `cm-2026-12-10-scheduler-new-workflows` → chatgpt (backup scheduler owner): add Cloudflare dispatches for the following.

| Workflow | Times (PT) |
|---|---|
| context-holds.yml | every 15 min, 10:05–18:50 |
| challenger-pregame-snapshot.yml | 07:45 and 10:45 |
| challenger-v5-evaluation.yml | daily, after grading |
| tier-challenger-research.yml | daily, outside capture windows |

  `sportsbook-precapture-prices.yml` already runs through the scheduler.

### Multi-runner trial 1
- [48700402443](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48700402443) dispatched 18:43 PT with the worker wait at 210 min ([#1043](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1043)). Clock job done; the V1+V3 worker, V2+V4 worker and snapshot job started on three runners.

## 20:30 PT update — multi-runner trial 1, qualification blockers, workflow repairs

### Multi-runner snapshot trial 1 (timed success 1 of 2): run [48700402443](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48700402443)
- **52 min end to end** (sequential took 3 h 37 m).

| Job | Duration |
|---|---|
| clock | 3 s |
| worker V1+V3 | 36 min |
| worker V2+V4 | 51 min |
| snapshot | 52 min |

- `status.parallel = verified_identical_v1_v2`: both workers' row keys and V1/V2 outputs were bit-identical to the parent's.
- Peak RSS: parent 7.6 GB; workers 7.0 GB and 7.6 GB, each on its own 16 GB runner.
- **7,810 predictions archived:** Demon 3,573, Goblin 2,276, PrizePicks standard 732, Underdog standard 683, Underdog alternates 546. All are NFL (Sunday): the NBA/NHL games had started.
- **V5 live inputs for the first time** (holds 48699419300):
  - 1,484 rows with a pregame decision; 295 with a teammate out, 202 with an opponent out.
  - Injury layer applied on 45 rows, opponent layer on 149.
  - Unavailable reasons: injury `fewer_than_3_games_without` 127, `no_split` 82, `fewer_than_3_games_with` 41; opponent `fewer_than_5_games_with_absent_player` 37.
  - Weights remain 0, so V5 = V4.
- **Sequential reproduction:** first attempt 48700570606 failed with a verifier import bug (fixed in [#1047](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1047)). Re-dispatched about 20:25 PT against trial 1's snapshot.

### Missing NHL challenger predictions: timing, not modelling
- In the sequential run (clock 14:55 PT, done 18:33), 4,068 NHL rows were eligible and all had incumbent probabilities, but 0 were archived. The start-time guard drops rows whose game starts within 15 min of completion, and NHL games began at 16:00. The same applies to the early NBA games.
- Fix: snapshots must run in the morning. ChatGPT's scheduler (#1042) dispatches 07:45–07:54 and 10:45–10:54 PT when no attempt exists. With the 52-min multi-runner path, both finish well before NHL and NBA starts. Verify at 08:00 and 11:00 PT.

### Qualification blockers (none qualified)
1. **Evidence time (structural, not a defect).** The gates require ≥10 untouched slates and ≥300 graded rows per slice, and archived pregame snapshots exist only from Dec 10. The earliest possible qualification is about Dec 19, if daily snapshots succeed and grade. Gates unchanged.
2. **Grading of archived predictions.** Today's archived rows are NFL Sunday games (graded after Dec 14) plus NBA/Underdog rows graded tonight.
3. **Model revision bridge** (handoff `cg-2026-12-10-goblin-qualification-artifact`), fixed in [#1045](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1045):
   - Slices are keyed by the exact revision recorded in each archived snapshot and emit `modelRevision` for `individual-approval-artifact qualify()`.
   - A missing revision is rejected and counted.
   - V5 is reported `frozen:false` and cannot qualify until frozen with a reserve.
4. **No qualified slice means no approved Goblin rows.** Discord delivery of approved Goblin rows (ChatGPT lane) correctly has nothing to send. Development estimates stay research-only and are never labelled qualified.

### Workflow failures (Claude models lane)

| Workflow | Status |
|---|---|
| Verifier 48700570606 | fixed (#1047); production rerun dispatched |
| V5 evaluation 48656295971 | transient; next run 48679849543 succeeded |
| NBA ESPN history 48697296334 (`unclassified`) | one-off; next run 48699928829 succeeded |
| NFL replay / NHL readiness OOM (48661317486, PR run) | heap fix on main; production push run 48664294503 succeeded |

Owned by ChatGPT, handoffs still open: mobile verification, multisport publication, failure supervisor.

### #1028 snapshot memo integrated
- [#1046](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1046): cherry-picked 4dbaaad94 under claude-models ownership. `history()` output identical to main (SHA-256 on the 12-01, 12-09 and 12-10 clocks: 326,653, 931,821 and 1,083,630 values); about 2.6–4.0 s per call.

### Neon PostgreSQL
- No Neon or PostgreSQL work exists in the repository, its branches, open PRs or coordination files. Proposal posted as handoff `cm-2026-12-10-neon-split`; nothing built yet, to avoid duplication or unauthorized cost.
