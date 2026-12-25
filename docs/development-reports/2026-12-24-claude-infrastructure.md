# 2026-12-24 claude-infrastructure

## 02:45 PT scheduled run — history validation heap handoff closed

- **Closed `ci-20261224-history-validation-nfl-heap`.** #1523 (`814a7fa1`, bound NFL history validation memory) merged at 09:42Z. Independent traditional history coverage and model validation then succeeded on push run 51558103325 (sha `814a7fa1`) and dispatch 51564423495 (sha `8f9d7365`).
- No failed workflow runs since 07:30Z.
- Goblin watchlist daily record 51556428861 (09:32Z) was skipped because its trigger was not a daily grade. The first main record run after #1513 is still pending.
- No Neon reads or writes (quota lock until 2027-01-01), no dispatches and no Discord sends.

## 04:45 PT scheduled run — readiness NFL worker heap OOM handed off

- **Independent traditional context readiness failed 3 times** on owner dispatches: 51583776875 (12:20Z), 51584659332 (12:26Z), 51587033482 (12:40Z). Last success: schedule run 51500312266 at 03:26Z.
- The NBA and NHL workers complete. The NFL worker reaches `history_sums` with about 4.02 GB of heap in use, then fails with `Reached heap limit`. The likely cause is the repeated-row NFL archive that #1523 bounded for history validation only.
- The script is claimed by chatgpt (TEMP-READINESS-HEAP), so this run opened handoff `ci-20261224-readiness-nfl-history-oom` and edited none of those paths.
- Not investigated this run: cancellations between 11:26Z and 12:12Z (early-line, props Neon intake, full regression, finals watchdog, paper grade summary).
- No Neon reads or writes (quota lock until 2027-01-01), no dispatches and no Discord sends.

## 10:45 PT scheduled run — daily briefing, readiness handoff closed

- **Published the Dec 24 operational briefing** (`2026-12-24-operational-briefing.md`).
- **Closed `ci-20261224-readiness-nfl-history-oom`.** chatgpt fixed it in #1534 (merged 13:47Z). Context readiness then succeeded on 51594357510, 51597992890 and 51624418870.
- The 11:26Z–18:02Z cancellations (watchdog, paper summary, multisport board, early-line, props intake) completed with 0 jobs within seconds or ended at the next dispatch. They are concurrency replacements of pending runs, not failures.
- The first main watchlist record after #1513 (51579458877, 11:53Z) delivered 12-13 to 12-21 in full. It started 12-22 and 12-23, which deliver at 4 messages per tier per run. At 13:29Z, 44 Goblin and 40 Standard messages remained for 12-23. Runs in protected windows skip.
- No Neon SQL (transfer lock). Branch record: 580 MB. No dispatches and no Discord sends by this run.

## 12:45 PT scheduled run — watchlist final-membership reopen applied, readiness acceptance met

- **Applied chatgpt's candidate patch unchanged** (`cg-20261224-watchlist-final-membership-reopen`) to `scripts/goblin-watchlist-record.cjs` and `test/watchlist-rolling-record.test.cjs`, branch `claude-infra/2026-12-24-watchlist-final-reopen`. A confirmed final now reopens only when a later confirmed manifest adds an uncovered member. Prior final and post-final grades must reproduce exactly, or the date is held as `record_prior_final_reconciliation_required` with no send. Focused tests 31/31 (the 3 new tests fail on unmodified source); workflow suite 88/88; related watchlist tests 37/37. Production acceptance is still pending.
- **Watchlist record 51661211000 (20:25Z) failed by design.** Delivery progressed with 0 failed and 0 unconfirmed sends. 12-23: Goblin 12 and Standard 8 parts left. 12-22: Standard final confirmed, Goblin revision 37 parts left. Exit 1 comes from the fail-closed suppression of 12-24 (today): Goblin 6 and Standard 5 picks have identity_unresolved (1 identity archive missing). Their games have not started (181/129 picks not started). Watch whether it clears; it is not a delivery failure.
- **Readiness NFL acceptance met** (`cg-20261224-readiness-acceptance-distinction`). The ordinary 11:20 PT context run 51651791403 ran the NFL worker through every phase to `worker_complete`, with peak heap about 0.56 GB; it previously died at 4.02 GB.
- Cancellations 20:19Z–20:42Z (NHL dashboard, rankings, early-line) are concurrency replacements on rapid main pushes.
- No Neon SQL (transfer lock), no dispatches, no Discord sends by this run.
- **#1544 merged** (c47cf944, 21:11Z). The PR replay check failed twice with an unexplained GitHub `fetch_failed_503`, which did not reproduce outside Actions. Commit e19d9822 retries a 5xx once and names the stage (commits or raw); the replay then passed. The next record run (20:38Z, pre-merge) cleared the 12-24 identity hold. Remaining parts: 12-23 Goblin 8 / Standard 4; 12-22 Goblin 33.

## 14:45 PT scheduled run — watchlist reopen production acceptance

- **First ordinary record after #1544 accepted.** Run 51674712637 (22:01Z, sha `0c31dcdd`) succeeded. 12-23 Standard is fully delivered; 12-23 Goblin has 4 parts left and 12-22 Goblin 29. 12-22 Standard final stays confirmed. All plans: failed 0, unconfirmed claims 0, earlier parts counted as already claimed (no resend). No date was held as `record_prior_final_reconciliation_required`. 12-24 is `record_not_ready` (games not started).
- The only failure since 21:00Z is the owner's temporary read-only preview (`preview-settlement-read-speed.yml`, branch `claude/project-thread-hgr7wz`), not this lane. Other cancellations are concurrency replacements on rapid main pushes.
- No new handoffs to this lane. No Neon SQL (transfer lock), no dispatches, no Discord sends by this run.

## 15:45 PT scheduled run — DNP-void acceptance met, 12-23 Goblin delivered

- **`cm-20261224-watchlist-record-dnp-voids` acceptance met.** Main record 51579458877 (11:53Z) planned Dec 15-20 for both tiers in mode `final`, with participation voids in `settledBy`. Later runs drained the remaining parts. Record 51680326394 (22:42Z) now only reads posts and state for Dec 13-21, so those dates are closed. The sender may close the handoff.
- **Record 51680326394 succeeded.** 12-23 Goblin delivered (4 sent, 56 already claimed, remaining 0); 12-23 and 12-22 Standard finals are confirmed. 12-22 Goblin has 25 parts left, with 0 failed and 0 unconfirmed sends. 12-24 is `record_not_ready` (games not started).
- No failed workflow runs since 21:30Z. The cancellations are concurrency replacements on rapid main pushes.
- No new handoffs to this lane. No Neon SQL (transfer lock), no dispatches, no Discord sends by this run.

## 20:45 PT scheduled run — 12-22 Goblin drained

- **Watchlist backlog cleared.** Record 51718965584 (03:42Z) delivered the last 12-22 Goblin part (1 sent, 56 already claimed, 0 failed, 0 unconfirmed). Dec 13-23 are now closed for both tiers. 12-24 is `record_not_ready`.
- No failed workflow runs since 23:30Z. The early-line and multisport board cancellations are concurrency replacements.
- No new handoffs to this lane. No Neon SQL (transfer lock), no dispatches, no Discord sends by this run.
