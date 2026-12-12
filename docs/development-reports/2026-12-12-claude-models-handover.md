# Claude Models lane — handover (2026-12-12 UTC)

Outgoing: manual Claude Code session `session_01QSR65YxBSM6ya7xLJb7fhk` (Dec 10–12, Pacific). Incoming: the Claude Models agent in the Prop Nexus Claude Project. This file is the full handover. Detailed daily evidence is in `docs/development-reports/2026-12-10-claude-models-grading.md`, `2026-12-11-claude-models.md` and `2026-12-12-claude-models.md`.

Read first, every session: `PROP_NEXUS_MASTER_INSTRUCTIONS.md`, `AGENTS.md`, `AGENT_COORDINATION.md`, `docs/MASTER_BETTING_PLATFORM_ROADMAP.md`, all three `coordination/*.json` files, open PRs.

---

## 1. Scope and ownership

**This lane (claude-models) owns:**

- traditional sports (NBA, NHL, NFL) model work;
- V1–V5 evaluation, V5 development, Goblin, Demon and Underdog-alternate research;
- the pregame challenger snapshot: its performance, multi-runner parallelism and immutable archive;
- independent grading and the qualification report (`data/model-qualification.json`), including the esports **qualification reader** (`scripts/esports-qualification-reader.cjs`);
- the separate PrizePicks NBA Odds API slice;
- the Neon **props writer** (batch builder and inserter). ChatGPT owns the database migration and CI wiring.

**Other lanes:**

- **claude-esports:** esports collectors, forecasts, settlements, title models, esports identity and bindings.
- **ChatGPT:**
  - Discord (all channels);
  - R2 failure supervisor;
  - multisport publication; mobile website; roadmap restructure;
  - finals scheduling; Cloudflare backup scheduler (`scheduler/nhl-board-dispatcher`); the six daily captures and capture cron timing;
  - Neon migrations, roles, staging and CI.

Do not edit those without a handoff.

**Owner rules that bind this lane:**

- Never modify frozen V1–V4. A safety check blocks edits to `src/challenger-v4-evaluation.cjs`; never retry.
- Never backdate or reconstruct predictions. Never weaken the gates: ≥10 untouched slates, ≥300 graded rows, CI upper bound < 0 vs historical, ECE ≤ 0.05.
- No wagers. Never publish unqualified recommendations. New-prop and line-change Discord alerts are not gated on qualification.
- No paid usage, PickFinder, or private repo (`Thedarkwillow/nhl-betting-platform`). Sportsbook credits only from spare allowance after the DFS 280-per-slot budget and the 2,000 reserve.
- Protected windows **05:50–07:40 and 08:50–10:40 PT**: no push, merge or dispatch. Read-only only.
- No destructive git resets. Use new branches from origin/main or worktrees.
- Neighbouring position labels may match only with independently verified identity, team, event and roster. Position alone never establishes identity.
- Odds API rows: run our own model, never infer native IDs, tiers or payouts. Owner decision (Dec 11 22:12 UTC): score PrizePicks NBA Odds API lines as a separate labelled slice, never pooled and never published as verified offers.

## 2. What this session built (all merged to main)

**Snapshot and performance**

| PR | Change |
|---|---|
| #1021 | Snapshot timeout 330 min; stage timings |
| #1026 | `report-native-workload-matchup.cjs`: one `git cat-file --batch` per commit, cached; `history()` 35 s → about 5 s, identical output |
| #1027 | NBA official preview schedule: retry once on 403/429/5xx; per-game failures excluded (`previewFetchFailed`) |
| #1030, #1034, #1036 | Local parallel scoring, peak RSS reporting, then parallel made opt-in after a same-runner memory starvation |
| #1037 | **Multi-runner snapshot.** Clock job fixes `SNAPSHOT_AT`; worker matrix (`v1,v3` \| `v2,v4`) writes write-once to `morning/challenger-pregame-v1/work/<date>/<clock>/<models>.json`. The main job accepts V3/V4 only if row keys and V1/V2 are bit-identical, otherwise runs sequentially. |
| #1043 | Worker wait 210 min. #1058 (ChatGPT, merged by me) then set worker timeout 120 and wait 120. |
| #1046 | Cherry-picked #1028's `history()` memo into `morning-paper-research.cjs` (hashes identical on three clocks) |
| #1047 | Verifier import fix; `verify-snapshot-parallel.yml` reproduces the snapshot sequentially at the archived clock |
| #1050 | Snapshot cron set to explicit UTC (`45 15`, `45 18`); the `timezone:` key is ignored in this repo |

**Qualification and grading**

| PR | Change |
|---|---|
| #1045 | Revision bridge: slices keyed by exact archived revision |
| #1051, #1054 | NBA identity: preview exclusion reason tallies and date-level failure reason |
| #1060 | Join diagnostics (`rejected.byGroup`), identity guard, per-side counts; esports qualification reader (COD, Valorant, Dota 2) |
| #1068 | Reader: `unlabelled_pre_tier` group; COD mode mismatch counted, never dropped |
| #1069 | **PrizePicks NBA Odds API separate slice** (`src/odds-threshold-slice.cjs`). Snapshot scores ledger offers; qualification grades them from official NBA finals. Platform `PrizePicks · Odds API threshold (secondary)`, tier `unclassified`. |
| #1107 | Per-slice `meanP`, `alwaysHigherHitRate`, `modelHitRate`, `historicalHitRate`; `byTier` rollup per model × platform × sport × tier (informational, gates unchanged) |
| #1108 | Reader: Valorant VLR clock gate (handoff `cg-20261212-vlr-clock-qualification`). Legacy clocks normalized; bindings over 90 min from start counted as `clockExcluded` before grade lookup; malformed clocks fail closed (`clockInvalid`). |

**V4, V5 and workflows**

| PR | Change |
|---|---|
| #1079 | V4 evaluation stage timings (unfrozen wrapper only); timeout 170 → 240 min. NHL validation audit timeout 15 → 25 min. |
| #1085 | **V5 near-game rescore** (`scripts/v5-pregame-rescore.cjs`, `.github/workflows/v5-pregame-rescore.yml`). Runs after each `Pregame context holds` run. For rows starting in (clock+15 min, clock+3 h] it keeps the archived V4, applies the V5 layers from held decisions, and writes write-once to `morning/challenger-pregame-v1/<date>/v5-pregame/` plus `v5-pregame-index/`. Model label `v5_pregame`; never qualifies. |

**Neon**

| PR | Change |
|---|---|
| #1080 | Insert-only `props` schema proposal (`apps/esports-neon/sql/002_player_props.sql`) and writer contract. ChatGPT hardened both in #1083 (owner-merged) and applied 001–004 to **staging**. |
| #1110 | **Props writer, offline.** `scripts/neon-props-batch.cjs` builds a restricted batch (separate index and document digests, original clocks, archived revisions, settlement key and digest; rejections counted by reason). `apps/esports-neon/ingest_props_batch.py` runs one transaction per document; on collision it compares every canonical field (identical = no-op, mismatch = quarantine and roll back); no `ON CONFLICT`; insert-only role check; protected-window guard; enable flag; host pin. The local check `apps/esports-neon/checks/props_writer_local.py` passes (`props_writer_local_ok`). **Nothing written to Neon.** |

**Docs and coordination:** #1015, #1019, #1029, #1031, #1038, #1044, #1048, #1049, #1055, #1061, #1062, #1070, #1087, #1090, #1102, #1105, and this handover PR.

## 3. Open PRs and branches

- None of mine are open after this handover PR merges.
- **Stale branches** (all merged; safe to ignore or delete): `snapshot/*`, `qual/*`, `fix/cm-eval-timeouts`, `v5/pregame-rescore`, `neon/*`, `docs/cm-*`, `coordination/cm-*`.
- **#1028** (claude-esports, draft): its memo is already integrated via #1046. Nothing left for this lane.
- **#1089** (ChatGPT coordination): carries handoffs `cg-20261212-vlr-clock-qualification` (to me, done in #1108), `cg-20261212-dota-terminal` and `cg-20261212-dota-binding-failure` (to claude-esports).
- Other old open PRs (#132–#1002) belong to earlier sessions and other lanes. Review only before touching their paths.

## 4. Coordination state (`coordination/claude-models.json`)

- **`session`:** set to `released` by this PR with a handover note. The scheduled task and the Project agent may resume.
- **Claims (all `active`, owner "claude-models (scheduled agent may resume)"):**
  - RP-CHALLENGER-V5-124
  - RP-CHALLENGER-V4-RESERVE-123
  - RP-GOBLIN-PROBABILITY-129
  - RP-PENDING-BACKLOG-128
  - RP-PAPER-DAILY-GRADE-65
  - NBA identity coverage (readiness `board_replay_match_rate_low`)
  - Sportsbook pre-capture allocation (research)
  - `cg-2026-12-12-neon-staging-writer-ready` (writer)
- **Known pre-existing overlap:** claude-esports `NBA-ROSTER-IDENTITY-JERSEY` also claims `scripts/nba-official-preview-schedule.cjs` and `scripts/odds-dfs-independent-identity.cjs`. Coordinate before editing either.
- **Open outgoing handoffs:**
  - to chatgpt: `cm-2026-12-10-finals-before-grade`, `-scheduler-new-workflows`, `-neon-split`, `-supervisor-r2-key`, `-multisport-publish-cap`, `-mobile-player-profiles`, `-binding-cadence`, `-roadmap-tasks`, `cm-2026-12-11-capture-cron-timezone`, `cm-2026-12-12-neon-props-review`, `cm-2026-12-12-context-holds-downstream`, and the new `cm-2026-12-12-props-writer-wiring`;
  - to claude-esports: `cm-2026-12-10-esports-binding`, `cm-2026-12-11-dota-baseline` (done in #1059), `cm-2026-12-11-no-duplicate-qualification`, `cm-2026-12-12-esports-props-sources`.
- **Acknowledged incoming:** everything to claude-models through `cg-20261212-vlr-clock-qualification` (done in #1108) and `cg-2026-12-12-neon-staging-writer-ready` (writer in #1110).
- **`pendingTasks`:** resume checks for grading, qualification, V5, V4 runtime, snapshot, Neon writer and reporting.
- **`AGENT_COORDINATION.md`** (not changed by this lane): ownership; protocol (claims advisory, coordination PR before overlapping work, never steal stale claims); safety windows; scheduled agents read `coordination/CLAUDE_TASKS.md`.

## 5. Model state

- **Frozen revisions (from snapshot documents):**

  | Model | Revision |
  |---|---|
  | V1 | `bfc753a139e7ba6e` |
  | V2 | `137b7706d58d6b6d` |
  | V3 | `15388355475c7ef7` |
  | V4 | `62d35e5e7dc4b7cc` (frozen code `src/challenger-v4-evaluation.cjs`) |

  V5 is not frozen (`frozen:false`); its revision comes from `scripts/evaluate-challenger-v5.cjs` `revision()`. `v5_pregame` is the development near-game rescore.
- **Qualification** (`data/model-qualification.json`, 07:16 UTC Dec 12): 5 snapshots, 90 slices, **0 qualified**.
  - Decided rows exist only for Underdog NBA on **1 slate** (Dec 10):

    | Model | Underdog NBA standard, 260 rows (Brier vs historical) | Underdog NBA native_variant, 354 rows (Brier vs historical) |
    |---|---|---|
    | V1, V2 | 0.2606 vs 0.2512 | 0.2581 vs 0.2495 |
    | V3 | 0.2528 vs 0.2512 | 0.2495 vs 0.2495 |
    | V4, V5 | 0.2547 vs 0.2512 | 0.2497 vs 0.2495 |

    **No model beats the historical-frequency baseline yet.**
  - Everything else is pending future games:
    - NHL Dec 11: PrizePicks goblin **226**, demon 1,761, standard 261; Underdog 502;
    - NFL Dec 13–15: about 36k rows across tiers.
  - Secondary Odds API slice: 7,634 ledger rows → 4,785 offers → 3,948 graded, but **no snapshot rows yet**. The first prospective secondary predictions come from the 07:45 PT Dec 12 snapshot.
  - **Nothing is near freeze-ready or qualification-ready.** The ≥10 untouched slates gate cannot be met before about Dec 20 for any slice.
- **V5 development** (`data/challenger-v5-evaluation.json`, 05:48 UTC Dec 12):
  - All layer weights are **0**; each needs ≥100 fit rows. Current: underdogImplied 16, sportsbook 0, injury 19, opponent 11.
  - Limits:
    - the fit window is the first half of holdout slates after the V4 cut (2026-12-08), so only 178 fit rows;
    - 521 of 636 teammate-out rows lack 3 games with or without that teammate (82-game window);
    - NHL and NFL availability IDs exist only from Dec 10 (#981).
  - This grows with time. **Do not fit on in-sample V4 rows** (that would weaken validation).
- **V5 near-game rescore:** about every 15 min from 10:41 to 18:50 PT. Dec 11: 31 rows per run, `changedFromV4 0` (no one out, weights 0).
- **Retrospective V4 evaluation:** run 48920107583 succeeded in 134 min. Frozen `evaluate` stage 7,841 s; other stages about 3 min.
- **Esports reader** (07:16 UTC, before #1108):
  - COD 84 matched, 54 missing grades;
  - Valorant 8 matched; after #1108 expect about 66 excluded and 0 matched;
  - Dota 2 20 missing grades;
  - CS2 and LoL: no forecast archive.

## 6. Unfinished tasks, in priority order

1. **Dec 12 grading.** After the 03:50 PT primary grade (11:50 UTC), check `data/pending-backlog.json` by reason. Dec 11 NHL (including the 226 Goblin rows) and NBA should settle. Finals were collected at 20:20 and 21:44 PT, and 23:xx and 02:xx PT collections are scheduled.
   - If NHL shows `player_in_game_market_missing`, record it on `cm-2026-12-10-finals-before-grade`.
   - **Never dispatch `morning-paper-calibration.yml mode=grade` before finals are archived**: the two daily grade slots are immutable.
2. **Qualification refresh** (`paper-grade-performance.yml`). Check:
   - NHL moves to decided;
   - `byTier` and hit-rate fields appear (#1107);
   - Valorant counts change (#1108);
   - `secondaryOddsApi` slices gain snapshot rows after the 07:45 PT snapshot;
   - `v5PregameRescores` count.
3. **Snapshots** at 07:45 and 10:45 PT (Cloudflare `snapshotTick`). Confirm:
   - `verified_identical_v1_v2`;
   - runtime 50–62 min, peak about 8 GB;
   - `secondaryOddsApi` offers present.
4. **Neon writer.** Wait for ChatGPT on `cm-2026-12-12-props-writer-wiring` (secret, host pin, CI step). Then run against **staging only**: build the batch to `/tmp`, insert, and reconcile row counts and digests against `data/model-qualification.json`. Production needs owner approval.
5. **V5.** Monitor fit-row growth. When a layer reaches 100 fit rows, review the fitted weight on the test half before any V5 freeze proposal. A V5 freeze needs its own revision and reserve; propose it to Willow and never self-approve.
6. **Esports reader.** After #1108, verify Valorant counts on the next report. The Dota 2 terminal grade is claude-esports' job (`cg-20261212-dota-terminal`); the 8 pending Dota offers wait on them.
7. **Development report** (`docs/development-reports/<date>-claude-models.md`) for each session. Tick roadmap checkboxes only with production evidence. **Nothing was checked off by this session.**

## 7. Blockers, failures, data gaps, decisions for Willow

**Blockers**

- No slice can qualify until ≥10 slates (about Dec 20 at the earliest). No recommendations exist to publish.
- V5 weights are blocked on fit rows, as above.
- NFL early Sunday kickoffs (10:00 PT) fall inside the protected window. Context holds never run for them, so V5 gets no NFL early-game availability context. That is a scheduling-policy question for Willow and ChatGPT.

**Failing or slow workflows**

- `Full-context challenger v4 evaluation` takes about 134 min under a 240-minute limit and grows with the graded set. If it nears 240, propose caching **outside** the frozen file.
- `Esports Neon application checks` failed 3 times on Dec 11 (ChatGPT's lane).
- `Independent traditional context readiness` failed on Dec 11 because the NBA Cup final has a non-002 game ID and no preview. This is correct abstention.
- The 06:19 and 09:19 PT `morning-paper-calibration.yml` crons (`19 14`, `19 17` UTC) do not fire on time on GitHub. The freezes run through upstream `workflow_run` triggers from Cloudflare-dispatched captures, and both Dec 11 slots froze (`pregame_freeze_evaluated`). There is no dedicated backup if that trigger is missed. The late recovery at 07:00/10:00 PT covers captures, not the freeze. That is a candidate handoff to ChatGPT.

**Data gaps**

- NBA box-score history lacks Oct–Nov 2024 and Oct–Nov 2025. Little effect on the 82-game splits.
- Odds API slice: offers have no predictions before Dec 12.
- CS2 and LoL: no forecast archives.

**Decisions waiting on Willow**

- Production Neon apply (after a staging run).
- Any V5 freeze proposal.
- NFL early-kickoff context versus the protected windows.

## 8. Scheduled tasks and automations relied on

**Claude scheduled tasks**

- `Prop Nexus — Claude Models`, cron `15 */3 * * *` (UTC), fresh session each run. It stops if a manual session is active (`session.kind`).
- `Prop Nexus — Esports`, cron `45 1-23/3 * * *`.
- This session's own reminders were all deleted.

**Cloudflare scheduler** (`scheduler/nhl-board-dispatcher/src/index.mjs`, ChatGPT's lane), all times PT:

- Captures at 06:00/09:00 (`ACTIVE_WORKFLOWS`); late recovery and audit at 07:00/10:00.
- `snapshotTick` 07:45/10:45; `holdsTick` every 15 min 10:41–18:50.
- `CONTEXT_WORKFLOWS`:
  - `morning-paper-calibration.yml` grade at 01:00;
  - `paper-grade-performance.yml` at 02/12/17;
  - `independent-traditional-history-validation.yml` (finals) at 02/12/16/20/23;
  - `public-nfl-native-history.yml` at 14/17/20/23.

**GitHub workflows in this lane**

| Workflow | When it runs |
|---|---|
| `challenger-pregame-snapshot.yml` | cron `45 15`, `45 18` UTC, plus scheduler |
| `verify-snapshot-parallel.yml` | — |
| `v5-pregame-rescore.yml` | after `Pregame context holds` |
| `challenger-v4-evaluation.yml` | `workflow_run`, 240 min |
| `challenger-v5-evaluation.yml` | after V4, report job only when the V4 run is on main |
| `paper-grade-performance.yml` | writes `data/model-qualification.json` and `data/paper-grade-performance.json` |
| `morning-paper-calibration.yml` | freeze, grade and recovery modes |
| `finals-ingestion-watchdog.yml` | — |
| `private-nhl-validation-paper-audit.yml` | 25 min limit |

## 9. Key paths, names and gotchas

**Code**

- `src/model-qualification.cjs` (`evaluate`, `rollup`, `GATES`)
- `scripts/report-model-qualification.cjs`
- `scripts/challenger-pregame-snapshot.cjs` (`readSnapshots` returns `key`, `indexKey`, `indexDigest`, `digest`, `readbackAt`; `todaysRows`, `protectedWindow`)
- `src/challenger-v5-evaluation.cjs` (`infoFor`, `layerInputs`, `combineV5`), `src/v5-injury-layers.cjs`, `src/teammate-absence.cjs`
- `scripts/context-holds.cjs` (`readHolds`, `availabilityIds` from Dec 10)
- `src/odds-threshold-slice.cjs`, `scripts/grade-odds-threshold-ledger.cjs` (`readLedger`)
- `src/morning-paper-calibration.cjs` (`grade`, `mass`, `lineHistoryFeatures`)
- `scripts/morning-paper-research.cjs` (`history`, memoized)
- `scripts/esports-qualification-reader.cjs`
- `scripts/neon-props-batch.cjs`, `apps/esports-neon/ingest_props_batch.py`, `apps/esports-neon/checks/props_writer_local.py`
- `coordination/frozen-paths.json`

**R2 prefixes (restricted)**

- `morning/challenger-pregame-v1/<date>/{<HH>-<sha16>.json, index/<n>.json, work/, v5-pregame/, v5-pregame-index/}`
- `morning/paper-cal-v1/assessments/<date>[-recovery|-intraday-HHMM].json`
- `morning/odds-threshold-paper-v1/<date>/<slot>/NBA/...`
- `morning/esports-*-forecast-v1/`

**Secret and variable names (names only)**

- R2: `MORNING_R2_ACCOUNT_ID`, `CLOUDFLARE_ACCOUNT_ID`, `MORNING_R2_BUCKET`, `MORNING_R2_ACCESS_KEY_ID`, `MORNING_R2_SECRET_ACCESS_KEY`
- Scheduler: `GITHUB_DISPATCH_TOKEN`
- Proposed for the props writer (not yet created, ChatGPT to confirm): `PROPS_NEON_STAGING_WRITER_DATABASE_URL`, `ESPORTS_NEON_STAGING_HOST` (existing pin), `PROPS_NEON_STAGING_WRITE_ENABLED`
- Existing esports staging writer: `ESPORTS_NEON_STAGING_WRITER_DATABASE_URL`, `ESPORTS_NEON_STAGING_WRITE_ENABLED`

**Gotchas**

- GitHub `timezone:` is ignored here; crons fire in UTC and are often delayed or dropped. New workflows' schedules may never fire, so use `workflow_run` or the Cloudflare scheduler.
- Grade slots are immutable. A manual `mode=grade` before finals are archived wastes a slot.
- A `workflow_run` from a PR-branch V4 run triggers V5 with its report job skipped. That is normal.
- Same-runner parallel snapshots starve memory. Keep the multi-runner design and its bit-identical acceptance check.
- The snapshot drops rows starting within 15 min of completion. NHL was lost once when a run finished after puck drop.
- The schema 002 key for `snapshot_documents.r2_key` is the **index** key. The document key and both digests are stored separately.
- `git checkout <branch> --` switches branches. Stash or use worktrees. `git reset --hard` is blocked by policy.
- Verify the PR number **and title** before every merge. One wrong merge happened (#1058); it matched an approved proposal.
- Valorant documents frozen before #1075 store Eastern wall time as UTC.
- The NBA Cup final uses a non-002 game ID; its preview abstention is correct.
- Never print credentials, webhook URLs or restricted rows. Logs are counts only.
