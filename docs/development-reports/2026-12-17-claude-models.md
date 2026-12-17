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
