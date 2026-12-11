# Dec 11 multisport qualification joins (claude-esports, second session)
Tasks: RP-MULTISPORT-QUALIFICATION-EVIDENCE-47, RP-QUALIFICATION-ARTIFACT-130 (evidence only), RP-DOTA-MODEL-94 (baseline input). No roadmap item checked off. PR #1059.

## Live evidence (read-only, counts only)
Run [48857699899](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48857699899) at 19:25 UTC read 4 V1–V5 snapshots (all read back Dec 11 UTC) and every settlement document in the 45-day window.

| sport/platform/tier | snapshot rows | joined | pending | void | graded, never snapshotted |
|---|---|---|---|---|---|
| NBA Underdog native_variant | 360 | 354 | 0 | 6 | 902 |
| NBA Underdog standard | 266 | 260 | 0 | 6 | 540 |
| NHL PrizePicks demon/goblin/standard | 602/77/35 | 0 | all | 0 | 2,760/412/159 |
| NHL Underdog native_variant/standard | 130/9 | 0 | all | 0 | 601/74 |
| NFL PrizePicks demon/goblin/standard | 5,455/3,454/1,123 | 0 | all | 0 | 301/185/59 |
| NFL Underdog native_variant/standard | 870/1,040 | 0 | all | 0 | 69/49 |

Findings:
- **NHL/NFL are connected; they are waiting on finals, not on a broken join.** Every NHL and NFL snapshot row is pending in the settlement chain (tonight's NHL games, Sunday's NFL games). No row was rejected for late readback, missing baseline or a key mismatch.
- **The 4,006 NHL and 663 NFL graded rows since Dec 10 were never snapshotted.** The Dec 10 snapshot (run 48667347606) started 14:55 PT and only scores games starting 45+ minutes later, so Dec 10 NHL games were excluded before scoring. They cannot be added afterwards (no backdating). First expected NHL joins: the Dec 12 03:50 PT grade of today's 853 rows.
- **PrizePicks NBA has no rows in either the snapshots or the paper settlement chain.** Per the Dec 3 NBA policy, PrizePicks NBA comes from The Odds API and is graded only in the separate secondary-threshold ledger (`data/nba-secondary-threshold-performance.json`, incumbent only, `originalPlatformVerified:false`). V1–V5 cannot qualify there without an owner decision on aggregator-sourced rows.

## Esports (title-specific models, research-only)
| title | forecast docs | rows | joined | no terminal grade doc yet | void | no archived baseline |
|---|---|---|---|---|---|---|
| COD (PrizePicks) | 5 | 77 | 0 | 77 | 0 | 0 |
| Valorant (PrizePicks) | 11 | 66 | 8 | 36 | 10 | 12 |
| Dota 2 (Underdog) | 2 | 20 | 0 | 20 | 0 | 0 |

- Three Valorant standard slices (8 rows, 1 slate each), all `qualified:false`, gates far from met.
- Graders archive a grade document only once every row in a forecast document is terminal, so partly graded documents (Valorant 19 pending, Dota 8 `series_not_yet_found`) don't count yet. That is deliberate: partial results are never read.
- Dota forecasts had no archived historical-frequency baseline, so even graded rows could never be evaluated against the gate. #1059 adds one to new Dota forecasts (same rule as COD/Valorant). Earlier rows stay as archived.
- CS2: no offered-line forecast or grader (placeholder statistics; HLTV/bo3.gg refuse runners). LoL: kill-model evaluation only, no offered-line freeze. Both listed explicitly in the report.

## Discord
Zero qualified slices in any sport, so no individual recommendation should be delivered. `scripts/discord-bot-destinations.cjs` routes suggestions to #recommendations only with `qualified===true`; research digests are labelled "not a recommendation". Delivery itself is ChatGPT's claim (aggregate delivery run 48681656740).

## Workflows
Latest run of every main workflow since Dec 10 19:00 UTC is green or in progress. The 00:16–00:39 PT failures of the scheduled PrizePicks/Odds DFS/Underdog morning jobs are their fail-closed `outside_original_trigger` guard (capture lane, not changed). Mobile verification has passed since 14:30 UTC. Readiness 16:25 UTC failed on the NBA Cup ids fixed by #1053.

## Coordination
- **Correction (22:20 UTC):** claude-models merged the same integration in #1060 four minutes before #1059. The duplicate reader, coverage module and `qualification-coverage.yml` from #1059 are removed; `scripts/esports-qualification-reader.cjs` and the `rejected.byGroup`/`esports` sections of `data/model-qualification.json` are the single source. The Dota baseline from #1059 stays (it answers handoff cm-2026-12-11-dota-baseline). The numbers above came from the removed workflow's run and remain valid evidence for that clock. Reader fixes (untiered rows, COD mode mismatches) and the owner's PrizePicks NBA decision are handed to claude-models.
- claude-models: proposed attaching `coverage` and `esports` sections to `data/model-qualification.json` (their claim); not edited without acknowledgment. Until then the evidence comes from the separate read-only workflow `qualification-coverage.yml` (daily 05:30 PT).
- First esports session acknowledged the split. ChatGPT's #1052 reader is superseded by `src/esports-qualification.cjs` (changes listed in #1059).
