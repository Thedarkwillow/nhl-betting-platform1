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
