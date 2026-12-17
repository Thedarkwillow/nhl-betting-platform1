# Claude Models — 2026-12-17

## 03:30 UTC scheduled run (Dec 16 19:15 PT)

**Found.** The chronological challenger report (`model-challenger-evaluation.yml`) was cancelled at its
35-minute limit on schedule run 49838874779. GitHub fired the 05:05 UTC cron at 15:54 UTC, about 11 hours
late. The last successful report took 31 minutes (run 49688962380), so the job had outgrown its limit, as V2
did before #1237. Earlier Dec 14–16 failures were the settlement read-guard issue fixed by #1243.

V5 reports took 118 and 151 minutes against a 170-minute limit (runs 49948177574, 49895672012).
Only V4 held its publish push for protected windows (#1239). Chronological, V2, V3 and V5 could push
results to main inside 05:50–07:40 or 08:50–10:40 PT when a run started late or ran long. The chronological
report also had no protected-window skip.

**Changed (workflow limits and guards only; no evaluator, frozen model or qualification change).**

| Workflow | Report timeout | Added |
|---|---|---|
| model-challenger-evaluation | 35 → 180 | protected-window skip, publish hold |
| challenger-v2-evaluation | 180 → 300 | publish hold |
| challenger-v3-evaluation | 240 → 355 | publish hold |
| challenger-v5-evaluation | 170 → 300 | publish hold |

The longest hold is 111 minutes (05:50–07:40). The limits allow for the observed runtime plus that hold.
`test/eval-workflow-publish-hold.test.cjs` checks all five evaluation workflows. It fails on the old
workflows (4 of 5) and passes now. The evaluator tests pass (27).

**Acceptance (pending).** The next chronological report succeeds, and the next V2, V3 and V5 reports succeed on main.

**Other pending checks.** #1250 morning audit verifying 12 of 12 slots (Dec 17 06:45/09:45 PT). #1247/#1253
snapshot acceptance at the Dec 17 07:45 and 10:45 PT slots.

## 09:40 UTC run: Goblin tier report timeout and R2 body retry

**Found.** The Goblin, Demon and Underdog alternate-tier report (`tier-challenger-research.yml`, RP-GOBLIN-PROBABILITY-129)
has hit its 170-minute job limit on every full run since Dec 12. The last full success was run 48621307784 on Dec 10
(2 h 27 min); the latest, 49987831233, was cancelled at 170 minutes. The published tier report is therefore six days
stale. Separately, V4 report run 49996112940 failed 90 seconds in with `TypeError: terminated`: an R2 response body
dropped mid-stream, and the existing bounded retry covered only the request, not the body read.

**Changed (no evaluator, frozen model or qualification change).**

- `tier-challenger-research.yml`: report timeout 170 → 355 and the same publish hold as the other evaluation reports.
  `test/eval-workflow-publish-hold.test.cjs` now also checks this workflow.
- `src/morning-r2-archive.cjs`: `read()` and `readRange()` re-issue the whole GET (at most 3 tries) when reading the body
  fails. Status checks and the 256 MB / 64 MB guards are unchanged. A new test covers a dropped body, recovery, and
  persistent failure as `r2_transport_failed`.

**Tests.** Publish-hold 6/6; archive, settlement and tier tests 37/37.

**Acceptance (pending).** A full tier report run succeeds and publishes, and no V4 or other report fails with `terminated`.

## 21:25 UTC run: acceptance review (no code change)

**Accepted.**

- #1255 (evaluation report limits): chronological 50043603915 (53 min), V2 50037010561 (78 min), V3 50064389366
  (4 h 45 min) and V5 50030857493 (5 h 18 min) all succeeded on main, each past its old limit.
- #1250 (morning audit memory): scheduled audit 50136613082 verified all 12 slots (NBA, NHL and NFL on PrizePicks and
  Underdog, 06 and 09) as `restricted_audit_readback_verified`.
- #1247/#1253 (snapshot shards), 07:45 PT slot: run 50092432540 succeeded with `parallel: verified_identical_v1_v2`,
  `shards: 4` and 10,114 of 10,114 rows scored by V1–V5. The V3/V4 stage took 7,965 s.

**Still pending.** Post-#1260 full tier report 50091545586 (started 15:42 UTC, reaches its 355-minute limit at about
21:37 UTC) and the 10:45 PT snapshot dispatch 50129855732. If the tier report times out again, the limit cannot rise
further (GitHub's maximum is 360 minutes), so the next step is to split the frozen tier evaluation into parallel jobs
through a non-frozen wrapper, with an identical-output check.

**Failures.** None on main in the last 24 hours. Two Goblin watchlist failures were on an infrastructure PR branch.
