# Prioritize expiring current context before historical profile scans — December 22, 2026 PT

Task: RP-LIVE-INJURIES-01 / RP-FULL-CONTEXT-MODEL-78. Existing ChatGPT early exact NBA injury wrapper claim. No roadmap checkoff.

## Evidence
Ordinary [role run 51172593399](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51172593399), archive job 158049732830, read back NBA foul profiles at 22:02:43 UTC before the existing PropLine current lineup/injury/odds collector completed. 30 projected NBA lineup rows, 34 adverse official NBA rows and 2,771 exact NBA book quote pairs were retained; 0 confirmed participation inferred. The next [Discord production run 51183460541](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51183460541) actually delivered 4 NBA Goblin and 4 NBA Standard incomplete-context research batches with confirmed receipts, 0 ranked selections and 163 deferred research entries. Its source preparation had 0 provider claims and 0 lineup-conditioned scores at 00:36 UTC; old current receipts cannot be revived. The existing role workflow is queued and the historical NBA starter collector remains held on rights. Queue delay, lack of new source receipts and missing independent fit are separate blockers.

The wrapper previously awaited historical NFL snaps and NBA reconciled fouls before beginning the time-sensitive current PropLine capture. A deterministic offline test placed a verified future game 17 minutes ahead; historical operations consumed four simulated minutes, so the pregame source attempt reached the strict 15-minute cutoff too late. This establishes a real ordering defect, not proof that the above production absence was caused by ordering rather than the long runner queue.

## Change
Keep current NFL role evidence first, then the unchanged current PropLine plan before historical snap and foul scans. The latter still run in their existing scope and order. No additional schedule, dispatch, endpoint, retries, quota, data rights, early NBA eligibility, cutoff or immutable claim changes. No confirmed participation or model activation. Each step retains the existing protected-window guard and exception isolation.

## Verification
The new time-based fixture failed before the change (cutoff_elapsed); after the change all five role-profile-window tests passed. The fixture verifies the opportunity to begin a current capture, not production readback or completion of a provider response. Require all applicable hosted checks before merge, then ordinary fresh source receipts and same-score eligible counts. Do not replay held sources or claim new qualified picks.
