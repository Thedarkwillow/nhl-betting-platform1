# NHL special-teams fallback proof diagnostics — 2026-12-28

Task RP-CHALLENGER-V5-124; existing ChatGPT special-teams stage/HTTP400 claim. Scope limited to collector summary and regression tests (not the Models forward-position rule).

## Actual ordinary production evidence

Scheduled run [52390449296 / 162053349668](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52390449296/job/162053349668) completed at 2026-12-28 21:47Z on checkout containing the earlier goalie-parser repair. Reported 19 verified live Event Summary fallbacks out of 28 attempts: 6 from 2023, 3 from 2024, 10 from 2025. 196 free requests within the existing cap, 1,100 already-archived markers, 110 prior holds skipped, nine new verified HTTP400 holds. Remaining failed fallbacks: one same-team goalie assist roster identity, six strength comparisons (two PP, two PK, two total), one incomplete skater set and one name mismatch. These are historical workload receipts, not current participation or model approval. The exact cause of the remaining goalie rejection was not reported because the special-teams collector did not propagate the parser's separate allowlisted proof substage.

## Repair and local test evidence

The ordinary special-teams summary now initializes failureProofDetails and passes it to the same existing countFailureDetail helper already used by the PP workload collector. No change to parser eligibility, source routes, source caps, retry holds, immutable archive acceptance, frozen predictions or qualification.

Regression fixture: same-team goalie credited with an assist but missing explicit official G/A/P table columns. Before the two-line change the new test failed because the proof-substage map was undefined while the rejection and immutable hold were correct. After the change the map contains only goalie_summary_scoring_columns; the game remains unarchived, six requests and the verified HTTP400 hold remain unchanged. Existing bounded position/period/strength rejection tests assert the new map stays empty for unrelated errors. Combined local collector, parser and strength tests: 73 passed, zero failures.

Hosted exact-head CI and next ordinary production readback pending. No forced replay or additional provider request. This change identifies a rejection stage; it does not establish that the live goalie rejection had the same underlying cause. Roadmap remains open.


## December 29 late Pacific / December 30 UTC: credited-goalie shift feasibility audit

Models' ordinary history run [52650412501](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52650412501) counted 625 games, 356 stored, 248 with special-teams records, and 21 rejected. All 21 were `goalie_blank_total_pp_blank` (20 assist credits, one scorer). Handoff `cm-20261230-nhl-pp-blank-goalie-total` requests another official proof source. The history collector already skips games with a special-teams archive; these 21 did not have such a record at that execution. Neither the three retained history raw sources nor the existing historical special-teams normalized records contain complete digest-bound goal/goalie shift evidence. Do not request the old games again merely to diagnose them.

In the existing special-teams fallback only, PBP and validated shift pages are already in memory. For the exact same rejection, count whether a credited goalie's shift spans the exact goal, with matching final ID, clock, teams and scores, unique box/roster identity, same-team goal credit and period/time/strength, explicit situation codes, nonoverlapping typed shift rows and independent positive box TOI equal to the shift sum. The goal's strength is split into PP/SH/EV; conservative ambiguous/empty-net situation codes and boundary times remain unverified. Counts refer to credited goalie goal instances, not unique games, and are feasibility candidates only, not proof of the complete per-strength workload. No raw values/IDs are reported, no additional requests, and the exact existing rejection and HTTP400 hold remain unchanged. The Models history collector and the goalie parser are unchanged.

Tests: two focused regressions fail on the unchanged collector, including a real fallback path with a synthetic blank total and blank PP cell. Updated collector plus exact refreshed main PP parser/tests and strength suite: 82/82 pass; the fixture still stores zero games with exactly six requests and immutable HTTP400 hold. The previous local PP test failure was a stale test blob, not a proven current-main regression.

Acceptance pending: next ordinary special-teams run, only when its existing frontier encounters a matching failure; report bounded counts by goal strength and hold stage. No guarantee these 21 older games are selected. A candidate is not sufficient to accept a goalie or skater workload. Subsequent separate work must retain authorized exact PBP/shift bytes and independent clock/credit evidence, replay the entire game and reconcile every skater, score and strength interval before any parser use. No new source call, no frozen change, no source eligibility change or qualification promotion. Roadmap remains unchecked.
