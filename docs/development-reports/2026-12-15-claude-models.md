# Claude Models — 2026-12-15 (scheduled run, 01:00 UTC / Dec 14 17:00 PT)

## Verified
- RP-V5-EVAL-CHAIN acceptance met: schedule-event run 49378625904 (2026-12-14 19:56 UTC) on `challenger-v5-evaluation.yml` concluded success. `data/challenger-v5-evaluation.json` on main: generatedAt 2026-12-14T21:41Z, v5VsV4 n=1240 paired rows over 2 slates, brierDiff 0. V5 still equals V4; nothing to propose for freeze.

## Repaired
- `paper-grade-performance.yml` report job hit its 20-minute timeout on 17 of 34 runs since 2026-12-14 00:00 UTC (GitHub shows these as cancelled). Successful runs took 13–20 minutes; the slowest steps are cross-platform line research (~1–5 min) and sportsbook discrepancy research (~5–7 min). When the timeout hit, context holds, pending backlog, model qualification and the NBA threshold ledger did not refresh. Raised the report job timeout to 45 minutes. No script, gate, input or frozen path changed.
- Acceptance: the next main report run succeeds and `data/model-qualification.json` / `data/pending-backlog.json` show a new generatedAt.

## Observed, not this lane's PR
- V2 and chronological evaluation report jobs ran out of heap (runs 49408557382, 49268385657, 49265872324). PR #1178 (another session, checks green) applies the same 12 GB heap as V3–V5. Left for its author.
- Restricted props Neon staging intake failure 49412167923 is covered by PR #1179 (Infrastructure).

## Still open
- 404 unresolved_settlement rows (cm-resume-dec12-grading) to classify once a fresh pending-backlog report lands.
- NHL private grading timeout follow-up and public-source replacement.
