# NHL special-teams fallback proof diagnostics — 2026-12-28

Task RP-CHALLENGER-V5-124; existing ChatGPT special-teams stage/HTTP400 claim. Scope limited to collector summary and regression tests (not the Models forward-position rule).

## Actual ordinary production evidence

Scheduled run [52390449296 / 162053349668](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52390449296/job/162053349668) completed at 2026-12-28 21:47Z on checkout containing the earlier goalie-parser repair. Reported 19 verified live Event Summary fallbacks out of 28 attempts: 6 from 2023, 3 from 2024, 10 from 2025. 196 free requests within the existing cap, 1,100 already-archived markers, 110 prior holds skipped, nine new verified HTTP400 holds. Remaining failed fallbacks: one same-team goalie assist roster identity, six strength comparisons (two PP, two PK, two total), one incomplete skater set and one name mismatch. These are historical workload receipts, not current participation or model approval. The exact cause of the remaining goalie rejection was not reported because the special-teams collector did not propagate the parser's separate allowlisted proof substage.

## Repair and local test evidence

The ordinary special-teams summary now initializes failureProofDetails and passes it to the same existing countFailureDetail helper already used by the PP workload collector. No change to parser eligibility, source routes, source caps, retry holds, immutable archive acceptance, frozen predictions or qualification.

Regression fixture: same-team goalie credited with an assist but missing explicit official G/A/P table columns. Before the two-line change the new test failed because the proof-substage map was undefined while the rejection and immutable hold were correct. After the change the map contains only goalie_summary_scoring_columns; the game remains unarchived, six requests and the verified HTTP400 hold remain unchanged. Existing bounded position/period/strength rejection tests assert the new map stays empty for unrelated errors. Combined local collector, parser and strength tests: 73 passed, zero failures.

Hosted exact-head CI and next ordinary production readback pending. No forced replay or additional provider request. This change identifies a rejection stage; it does not establish that the live goalie rejection had the same underlying cause. Roadmap remains open.
