# Preserve reconciled NBA source minute precision on archive replay

2026-12-28 PT — development evidence; implementation pending hosted CI and ordinary production readback.

RP-CHALLENGER-V5-124 / NBA-FOUL-ARCHIVE-NUMERIC-MINUTES / NBA-ESPN-ARCHIVE-MINUTE-GATE / NBA EXPLICIT FOUL-DRAW SOURCE. Actual role run 52330135622 (08:35 PT) held one foul_player_identity_minutes_mismatch. Reproduced a false rejection on the original exact source threshold: 30:01 vs official 29:01 is one minute, but rounded 30.02 on replay exceeds one. Persist parsed source precision on new captures and validate rounded feature consistency; do not infer missing values or reopen any legacy marker. Counts-only detail distinguishes possible legacy rounding from genuine differences. Actual prior held cause unknown. 37/37 focused synthetic local tests passed (16 foul + 21 collector); four real-archive fixture tests require hosted regression. No extra provider calls, qualification changes or frozen edits. Roadmap outstanding until actual ordinary readback and independent qualification.

Acceptance: all applicable hosted checks must succeed, exact head and clean mergeability verified; inspect actual ordinary source/score/readback counts after merge, not fixture data. No roadmap boxes checked.
