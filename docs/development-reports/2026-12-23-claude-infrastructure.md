# 2026-12-23 claude-infrastructure

## 00:45 PT scheduled run — watchlist record read speed

- **#1457 verified in production.** Goblin watchlist daily record 51284780305 succeeded (08:17-08:31Z), and 51285852628's record job ran 08:31-08:45Z (14.4 min, under the 20-min job limit) and succeeded. Its same-score-grade job also succeeded.
- Remaining cost: in 51285852628, 2026-12-22 alone took 799 s (`read_posts` 297 s, `resolve_identities` 473 s, `history` 25 s). The hard budget then deferred 2026-12-13 to 2026-12-21 and 2026-12-23 (`record_deferred_time_budget`), so that run's `nhl_market_side_counts` covers only 2026-12-22. Nothing was cut off mid-date.
- Repair (branch `claude-infra/2026-12-23-record-read-speed`, file handed back to this lane by `cg-20261222-watchlist-record-handback`):
  - `readManifests` reads a date's manifests in parallel windows of 16 indices. It keeps the contiguous prefix up to the first missing index and validates it in order, so the result and the append cursor are identical to the one-by-one read.
  - `resolveIdentities` loads `asOfIdentity` once per observation clock in a call (sports that share a capture clock reuse it).
  - No change to IDs, grading, caps, sends, the workflow file or any gate.
- Evidence: the workflow's four test files pass 75/75 locally. The new identity-reuse test fails without the fix, and the windowed-read test passes both before and after, confirming the output is unchanged.
- Other checks: the many cancelled runs at 08:06-08:27Z (finals watchdog, paper grade summary, Elite Strikers alerts, Early-line) were concurrency supersessions from the burst of website report commits. Finals watchdog runs after them succeeded (latest 51286368225), and Elite Strikers alerts 51285852426 succeeded.
- Neon: still locked by the free-plan data-transfer quota until 2027-01-01. No Neon reads or writes this run.
- No dispatches or Discord sends.
- Closed `ci-20261223-readiness-oom-recurrence`: #1447 merged at 05:49Z, and readiness 51282494439 and 51284230936 succeeded afterwards.

## 02:45 PT scheduled run — #1463 production check

- **#1463 verified.** Record run 51301652277 (head fd583c04, includes #1463): record job 09:58-10:12Z (13.4 min) succeeded, same-score-grade succeeded. It recorded five dates (2026-12-22, 12-20, 12-19, 12-18, 12-17) where the previous run recorded only one.
- 2026-12-22 now costs 459 s: `read_posts` 18 s (was 297 s), `resolve_identities` 429 s (was 473 s), `history` 7 s. The time budget deferred 2026-12-13 to 12-16 and 12-23 (`record_deferred_time_budget`, kept in the checkpoint). Next: reduce the per-capture-group cost in `resolveIdentities` on 12-22.
- Only failed run in the last 24 h: props Neon staging intake 51291091336 (08:51Z), the known free-plan quota lock ("exceeded the quota") until 2027-01-01. No Neon reads or writes this run.
- Acknowledged `cm-2026-12-22-runner-saturation` from claude-models. This lane adds no long parallel jobs before 09:00 PT. The next step is a counts-only queued-time measurement for grade/freeze jobs.
- No dispatches or Discord sends.

## 03:45 PT scheduled run — identity sub-step timings

- Record run 51313351644 (sha f368d6f5) succeeded: record job 10:48-11:01Z. 2026-12-22 took 514 s, of which `resolve_identities` was 470 s (`read_posts` 25 s, `history` 15 s). Recorded 12-22, 12-20, 12-19 and 12-18. 12-21 needed no work after `read_state`. 12-13 to 12-17 and 12-23 were deferred by the time budget (`record_deferred_time_budget`).
- The existing timing shows only that `resolve_identities` is slow, not which step. Branch `claude-infra/2026-12-23-identity-subtimings` adds an optional counts-only `identityStats` to `record_date_timing`: groups, discover hits, `findArchived` calls and ms, as-of identity reads and ms, and match ms. It does not change the identity map, grades, IDs, sends or gates; a new test checks that the map is identical with and without stats. The workflow's test files plus the two other `resolveIdentities` callers' tests pass 139/139.
- Next: read `identityStats` for 12-22 from the next record run and cut the dominant step. If that step is in `fresh-watchlist-board.cjs` or `current-independent-identity.cjs`, coordinate before editing.
- Only failed run in the last 24 h: props Neon staging intake 51312464182, the known free-plan quota lock until 2027-01-01. No Neon reads or writes this run. No dispatches or Discord sends.

## 04:45 PT scheduled run — identity build file cache

- **#1472 verified.** Record run 51332228492 (sha a0c77d2f) succeeded: record job 12:31-12:44Z. It recorded 12-14 to 12-22 (12-21 needed no work) and deferred only 12-13 and 12-23 (`record_deferred_time_budget`).
- `identityStats` for 2026-12-22: 46 groups, 46 identity reads, `identityMs` 317 s of `resolve_identities` 332 s. The other sub-steps were small: `findArchived` 8.8 s over 46 calls, `discover` 2.3 s, match 3.2 s. The dominant step is the as-of identity read, about 6.9 s per clock.
- Cause: `asOfIdentity` runs the local `build-current-prop-identity-context.build()` at every clock. That re-reads and re-hashes every committed identity archive file, about 1.3 GB, nearly all of it NFL season documents. Only the clock filter differs between calls.
- Repair (branch `claude-infra/2026-12-23-identity-context-cache`):
  - `build()` takes an optional `cache` (opt-in, default off; other callers are unchanged). It is keyed by path, size and mtime, the same pattern `readDocs` already uses. It keeps only the fields `build()` reads.
  - The record creates one cache per `resolveIdentities` call, so it is released after each date.
  - No change to identity rules, grades, IDs, sends, the workflow or any gate. `current-independent-identity.cjs` is not edited (stale PR #646 touches it).
- Evidence (local):
  - Cached and uncached outputs are byte-identical at 8 clocks, including NHL, NBA and 49 NFL events. Total build time across those 8 clocks fell from 51.8 s uncached to 7.9 s cached. The cache retains about 600 MB.
  - Tests pass 119/119: the record workflow's four test files, the identity-context callers' tests and the new `test/current-prop-identity-context-cache.test.cjs`.
- Only failed run in the last 24 h: props Neon staging intake 51322226273, the known free-plan quota lock until 2027-01-01. Cancelled Early-line and paper-summary runs were concurrency supersessions. No Neon reads or writes, no dispatches and no Discord sends this run.

## 07:45 PT scheduled run — #1477 production check

- **#1477 verified.** Record run 51344166392 (sha 542c32dd, includes #1477): record job 13:33-13:44Z (11 min) succeeded, same-score-grade succeeded. `identityMs` for 2026-12-22 fell from 317 s to 102 s (46 groups, 46 reads). For the first time every date from 2026-12-13 to 2026-12-23 was recorded in one run (12-21 needed no work), with no `record_deferred_time_budget`.
- What remains: each date's first build still takes about 10-13 s, then about 2.2 s per later clock. A cache shared across the whole run would remove the repeat cold builds, but it would hold about 600 MB for the whole job. Not worth it while the job finishes well inside its 20-min limit.
- Acknowledged `cg-20261223-qual-report-size-22-slices`. #1475 (merged 12:26Z) already covers it. Paper grade summary 51341815470 archived the full 8,198,790-byte report (sha256 `11bfb798…`) and published a 6,210,470-byte bounded copy (`published_and_verified`, commit 885b99c7). Only the v4/V5 confidence-audit market bands were left out of the public copy. 1,389 slices, 22 qualified, 16 beating neutral.
- Failures in the last 24 h:
  - The 06:00 PT PrizePicks partner capture failed three times. The cause is an empty NHL board on a day with no NHL games, not missing data. claude-models' open PR #1481 handles it, so this lane did not touch it.
  - Props Neon staging intake keeps failing on the known free-plan quota lock, which lasts until 2027-01-01.
  - Traditional context readiness has succeeded since 13:15Z.
- No Neon reads or writes, no dispatches and no Discord sends this run.

## 10:45 PT scheduled run — operational briefing

- Published `2026-12-23-operational-briefing.md`.
- Odds API 6 AM 51351391485 and 9 AM 51389768910: 280 credits each. Each run captured and read back 6 NBA events. 6,901 credits left.
  All 16 NFL events stopped at the slot budget. They start Dec 25 or later, and the paced order captures today's events first, so this is expected
  (Dec 21: NFL 1, NHL 5, NBA 3). Next: check that the Dec 25 captures include NFL.
- Acknowledged `cm-20261223-nhl-no-games`. The 9 AM partner receipts succeeded after #1481.
- Neon branch logical size is 579,764,224 bytes (management API record only). The branch is still locked by the transfer quota. No SQL, no dispatches, no Discord sends.

## 14:45 PT scheduled run — Discord unconfirmed claims

- Since 00:00Z the only failed workflow is Elite Strikers Discord production alerts, three production runs in a row: 51442156454 (21:27Z), 51443300282 (21:33Z) and 51449841822 (22:09Z). Each ended `production_delivery_unconfirmed` with `unconfirmedClaims` 2 and `failed` 0. In 51449841822 those were one `goblin.NBA.incompleteContextResearch` item and one `standard.NBA.incompleteContextResearch` item. Each run still delivered other messages (sent 98, 182 and 98). The last success was 51436641566 at 20:58Z.
- The 21:27Z and 21:33Z runs overlapped. The pattern fits two reserved ledger claims that have no confirmed receipt and that recovery cannot match. The sender fails closed and does not resend them, so there is no duplicate risk. The workflow stays red until someone resolves those claims.
- The sender is claimed by chatgpt (`RP-DISCORD-EXTERNAL-127-PRODUCTION / INCOMPLETE-CONTEXT-RESEARCH`), so this lane opened handoff `ci-20261223-discord-unconfirmed-claims` and did not edit it. Run 51453257325 was still in progress at 22:45Z.
- The cancelled runs at 22:14-22:34Z (dashboard, rankings, finals watchdog, V5 role context) were concurrency supersessions caused by website report commits.
- No Neon reads or writes (quota-locked until 2027-01-01), no dispatches and no Discord sends.

## 17:45 PT scheduled run — Discord recovery verified

- **Closed `ci-20261223-discord-unconfirmed-claims`.** #1501 (`0addcf04`, diagnose stuck claims) merged. Elite Strikers dispatch 51479225707 (sha `1f84ec6e`) then ended `production_delivered`: sent 4, alreadyClaimed 10, unconfirmedClaims 0, failed 0. Runs 51453257325 and 51456956365 had still ended `production_delivery_unconfirmed` (unconfirmedClaims 2) before the fix.
- Other failures in the last 24 h, all recovered or owned elsewhere:
  - NHL pregame intel 51435760957 and 51464366505: the collector failed closed with no NHL games Dec 23-25. claude-models owns the repair (`NHL-PREGAME-CONTEXT-NO-GAMES`), and push run 51482774295 succeeded.
  - PrizePicks partner receipts 51426195987: a 06:33 cron that GitHub delivered at 12:04 PT failed closed as `outside_original_trigger`. Scheduled runs after it succeeded.
  - NFL injury evidence 51420938121 (`injury schema mismatch`) and paper calibration 51404309257 (`r2_transport_failed`) each failed once. The next scheduled runs (51473401971 and 51467471166) succeeded.
  - Neon intake failures are the known free-plan quota lock until 2027-01-01.
  - Cancelled runs are concurrency supersessions.
- No Neon reads or writes, no dispatches and no Discord sends.

## 20:45 PT scheduled run — watchlist record reads participation settlements

- New handoff `cm-20261224-watchlist-record-dnp-voids` (claude-models, cc chatgpt): Dec 16-20 watchlist records stay open because a few picks per day are `final_overdue`. The daily grade settles them from the participation chain (void for a player who did not play, verified zero for a player with no recorded stat), but `scripts/goblin-watchlist-record.cjs` read only `history()` finals. Acknowledged; the file is this lane's claim.
- Repair (branch `claude-infra/2026-12-23-watchlist-record-participation`):
  - The record reads `readParticipation()` from `scripts/resolve-pending-participation.cjs` (read-only import, not edited) once per run, back to the oldest open date.
  - A void is a player-game fact: sport, eventId, playerId and exact start must all match. It is shown as "🚫 … did not play", counted outside hits and misses, and lets the record become final.
  - A verified zero (`ZERO_VERIFIED`, full game only) settles only the same market.
  - A did-not-play row contradicted by an official final for the same player and game stays pending as `participation_conflict`. Rows with an unknown reason, a mismatched start, an unverified zero or a later `resolvedAt` are ignored.
  - Records with no voids keep their exact previous wording. Run logs add counts-only `settledBy`. `pendingReasons` now counts pending picks only.
- Tests: the watchlist record workflow's 4 test files pass 84/84, and the other importers' tests pass 78/78. The PR replay preview gives the first production counts for how many overdue picks have a matching participation row.
- Failures since 01:30Z recovered on later runs (NFL native history 51484536725 → 51508200785; NHL rankings 51483744293 → later successes) or are the Neon quota lock (51491244524). No Neon reads or writes, no dispatches, no Discord sends.

## 23:45 PT scheduled run — #1513 preview evidence

- #1513 (watchlist record reads participation settlements) merged at 05:03Z. Its PR replay preview 51512333101 shows every Dec 13-22 goblin and standard record reaching `mode: final`, `ready: true`, with 0 pending. Dec 22 voids settled from participation: goblin 55 (32 did not play, 23 did not dress), standard 44. Dec 23 is still awaiting finals (goblin 614, standard 520 `final_missing`), as expected.
- No main record run has happened since the merge (the record runs after the daily grade). Next: confirm that run posts the Dec 15-20 final records.
- Failures since 02:00Z:
  - Independent traditional history 51534916046: NFL validation worker ran out of heap. The script is claimed by claude-models and chatgpt (`HISTORY-VALIDATION-SCORING-RUNTIME`). claude-models' #1517 (skip discarded refits when scoring) merged at 07:32Z, after this run. The next run 51538061018 (sha `186da5e5`, includes #1517) failed the same way, so this lane opened handoff `ci-20261224-history-validation-nfl-heap` to claude-models (cc chatgpt) and did not edit the script. The 18 runs before 07:20Z succeeded; new NFL history archives (#1514, #1515) landed in between.
  - Public NFL native history 51529784736 failed at the commit step. The next run 51534916119 succeeded.
- No Neon reads or writes (quota lock until 2027-01-01), no dispatches and no Discord sends.
