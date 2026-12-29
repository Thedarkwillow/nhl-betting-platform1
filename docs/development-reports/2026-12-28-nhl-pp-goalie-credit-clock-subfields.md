# NHL power-play historical credit and clock proof — 2026-12-28 PT

RP-CHALLENGER-V5-124 / RP-FULL-CONTEXT-MODEL-78. Scoped existing source-parser claim, not a model or qualification change.

## Production evidence

Ordinary role run [52411603264](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52411603264), job 162127535789, 16:07 PT, inspected 34 eligible games; 31 existing receipt markers, 3 new claims reusing retained exact raw triples, 0 provider calls, 0 paid requests, 0 new readbacks. All three held on goal roster credit: 2 same-team goalie assists and 1 same-team goalie scorer; proof details 2 clock-invalid and 1 credit-blank. Later ordinary run [52425901783](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52425901783) 17:43 PT: same 34 inspected, 31 markers, 3 existing daily holds, 0 new claims/requests/readbacks. The precise field causing each actual hold was not yet identified. No source claim was cleared or repeated.

## Red-to-green repair

The existing narrow omitted-goal proof for assisting goalies did not symmetrically support an omitted assist for a scorer. The new path accepts only one blank assist field alongside explicitly positive equal goal and point counts, exact independent goalie identity, positive reconciled total and strength clocks, complete ordinary scoring list and final team score, and independently complete box and summary skater G/A/P verification. Original goalie goals/assists (if provided) must match; no goalie enters a skater PP workload row or receives a skater point. All unknown/contradictory cases remain held. This is algebraic proof of a narrowly omitted noncredit, not defaulting an unknown stat to zero.

Additionally bounded fixed diagnostics distinguish missing/malformed summary total, PP, SH, EV, independent box clock, and precise blank G/A/P field or multiple fields. No raw values or identities are logged. The source still requires explicit valid clocks: missing strength seconds are never inferred.

New local red-to-green regression on scorer shape and bounded subfield counts; retained raw receipt replay fixture verifies digest, exact 36 skaters, no provider request or duplicate receipt, corrupted credit held. Tests are synthetic, not live recovery. Verify actual ordinary retained packet readback before acceptance. No spending, schedule, frozen models, current goalie/PP-unit participation, or approval gates changed.

Local verification: 42/42 parser/collector tests and 9/9 historical archive tests (51/51 combined). Existing role/source rights unchanged.

## 21:06 PT ordinary special-teams readback and narrow scorer total proof

Run [52450795100](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52450795100), job 162256135909: 34 focused hosted tests passed; 11 newly verified fallback TOI games (6 season 2023, 5 season 2024), 1068 existing archives, 20 HTTP 400 official-TOI responses, 20 bounded fallback attempts (11 accepted, 9 held), 10 unpublished shifts and 70 existing holds. The nine rejected fallback cases included six strength reconciliation discrepancies, one skater identity mismatch, one incomplete skater set and one same-team goalie scorer with precise `goalie_summary_clock_total_blank` proof detail. No additional run or repeated denied route was requested.

New local failing regression reproduces that precise detail with an otherwise independently reconciled scorer. For that scorer only, a blank summary total can be redundant if ALL three explicit summary strength durations sum **exactly** to the independently published positive official box goalie time. Missing, malformed or conflicting strength times, even a one-second total mismatch in this exceptional path, unresolved credits, final score or identity remain held. A missing goalie total triggers the existing full ordinary skater-credit verification, including when all goalie scoring cells are explicit; any published goalie box credits must agree. No goalie skater row, inferred strength duration, current participation, frozen model or gate change. 52/52 local parser/collector and historical archive tests passed. This is a tested source-proof repair, not proof that the actual held game has these required independent strength values. Actual ordinary immutable readback required.
