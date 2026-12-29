# NHL power-play historical credit and clock proof — 2026-12-28 PT

RP-CHALLENGER-V5-124 / RP-FULL-CONTEXT-MODEL-78. Scoped existing source-parser claim, not a model or qualification change.

## Production evidence

Ordinary role run [52411603264](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52411603264), job 162127535789, 16:07 PT, inspected 34 eligible games; 31 existing receipt markers, 3 new claims reusing retained exact raw triples, 0 provider calls, 0 paid requests, 0 new readbacks. All three held on goal roster credit: 2 same-team goalie assists and 1 same-team goalie scorer; proof details 2 clock-invalid and 1 credit-blank. Later ordinary run [52425901783](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52425901783) 17:43 PT: same 34 inspected, 31 markers, 3 existing daily holds, 0 new claims/requests/readbacks. The precise field causing each actual hold was not yet identified. No source claim was cleared or repeated.

## Red-to-green repair

The existing narrow omitted-goal proof for assisting goalies did not symmetrically support an omitted assist for a scorer. The new path accepts only one blank assist field alongside explicitly positive equal goal and point counts, exact independent goalie identity, positive reconciled total and strength clocks, complete ordinary scoring list and final team score, and independently complete box and summary skater G/A/P verification. Original goalie goals/assists (if provided) must match; no goalie enters a skater PP workload row or receives a skater point. All unknown/contradictory cases remain held. This is algebraic proof of a narrowly omitted noncredit, not defaulting an unknown stat to zero.

Additionally bounded fixed diagnostics distinguish missing/malformed summary total, PP, SH, EV, independent box clock, and precise blank G/A/P field or multiple fields. No raw values or identities are logged. The source still requires explicit valid clocks: missing strength seconds are never inferred.

New local red-to-green regression on scorer shape and bounded subfield counts; retained raw receipt replay fixture verifies digest, exact 36 skaters, no provider request or duplicate receipt, corrupted credit held. Tests are synthetic, not live recovery. Verify actual ordinary retained packet readback before acceptance. No spending, schedule, frozen models, current goalie/PP-unit participation, or approval gates changed.

Local verification: 42/42 parser/collector tests and 9/9 historical archive tests (51/51 combined). Existing role/source rights unchanged.
