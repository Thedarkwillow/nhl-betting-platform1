# NHL rejected shot-source retention — 2026-12-30

Tasks: RP-FULL-CONTEXT-MODEL-78 / RP-CHALLENGER-V5-124. Research-only, restricted archive evidence; no model or roadmap acceptance change.

## Observed ordinary production gap

On Dec 30, ordinary role run [52837158822](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52837158822/job/163562883999) recorded one authorized historical NHL shot attempt rejected as `shot_player_totals_sog_above_box`, with zero newly verified shot games. This counts-only reason is not proof which play or box field is wrong. The collector stored raw play-by-play only after successful normalization, meaning a rejected response was not durably retained by this lane for later investigation. Other lanes' copies have not been established. Subsequent ordinary run 52852044706 encountered existing daily holds rather than requesting these games again.

## Scoped change

Under the existing per-game daily attempt claim and free request bound, retain the bounded already-fetched raw source separately from normalized success, using immutable hash-addressed storage and readback. Record a restricted candidate receipt binding the attempt day, expected event/start, prior verified PP digest, official box digest, raw play-by-play digest and actual observation/readback clocks. The marker explicitly says verifiedShotPacket=false. Raw candidate readback count is separate from `readbackGames`; only the unchanged parser, official box/PP roster reconciliation and successful normalized receipt qualify a verified shot packet. A candidate is not a final, feature, grade, accepted game, approved weight or forecast. No historical receipt is overwritten. Previously rejected raw responses are not recovered by this change. A later archive-only raw-source audit would first have to verify all bindings and source clocks, then independently reconcile the mismatch; do not assume excess SOG is a duplicate or silently drop a play.

No new routes, schedules, requests, paid calls, frozen model changes, qualification changes, or raw publication. Existing daily claim prevents repeated requests. Protected-window checks apply to newly added raw and marker writes.

## Local verification

Exact baseline failed the new regression (9/10); revised collector/test pass 10/10. The synthetic rejection confirms one raw candidate marker and zero success receipts/readable verified shot packets, repeated claim does not refetch, protected-window crossings do not create inappropriate candidate markers, and conflicting immutable bytes fail closed. This is regression evidence, not live coverage. Ordinary post-merge logs and immutable candidate receipt replay are still required. Keep the roadmap acceptance open.
