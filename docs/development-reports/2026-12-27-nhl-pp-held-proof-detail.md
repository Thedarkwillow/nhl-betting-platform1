# NHL held PP proof detail — Dec 27, 2026 PT

## Actual ordinary production evidence

- Role/workload run 52133906240, archive job 161212643990 (08:16 PT): 63 eligible completed games; two verified games (72 skaters; 54 positive and 18 zero PP exposure), eight raw source readbacks; six held: three nonempty fifth shootout scoring buckets, three same-team goalie assists not independently verified.
- Role/workload run 52133950756, archive job 161217161559 (08:29 PT): five verified games (180 skaters; 119 positive and 61 zero PP exposure), eight raw source readbacks; three held: two nonempty fifth shootout buckets, one same-team goalie assist not independently verified. Do not sum distinct games across runs unless event identity is separately reconciled. Zero paid requests. Neither run has actual parent forecast rows; separate benchmark quote pairs do not establish fitted context.
- Existing generic reasons cannot distinguish which goalie scoring/identity/strength/clock proof fails or the structural shape of the fifth bucket. Do not infer a shootout result or goalie credit from those reasons alone. Existing raw immutable receipts are retained; no repeat provider request needed for replay where eligible.

## Local candidate under protected capture window, not deployed

Exact current main blobs before editing: src/nhl-power-play-evidence.cjs a9040f8945f35a7258136b2e34fe582b768ca7f2; test/nhl-power-play-evidence.test.cjs b126a0f311bbf4fdbc40c39203e4d595576d67d1; scripts/collect-nhl-power-play-workload.cjs cd556b36681ebca52fd56353132386a03c44f0bd.

New finite counts-only proof-detail maps distinguish missing/conflicting goalie scoring columns, identity, clock, credit and strength proofs; nonempty fifth-bucket shape distinguishes multirow, malformed, assists, final winning-team and exact skater/strength categories. These diagnostics do NOT accept any previously held row. Existing top-level reasons remain unchanged. Ordinary and archive-only retained readback propagate allowlisted proof details; corrupt or held raw triples do not write verified workload or consume a new archive-only attempt. No raw ID, value, name or provider call is added.

Red tests reproduced unavailable proof-stage counts and the retained replay wrapper dropping the new detail; final 47/47 tests passed (PP evidence, PP final schedule, role-profile window). Final local fixture success is not production proof. Existing same-team goalie or fifth-bucket holds remain in force. At first permitted checkpoint refresh main, lane claims, PRs, exact blobs, hosted checks and production logs; claim only the relevant paths and deploy if no overlap, then use ordinary retained replay to verify actual subreason counts. No extra tasks, paid requests, frozen models or gate edits.
