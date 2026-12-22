# NFL explicit active news discovery — 2026-12-21 Pacific

Tasks RP-LIVE-LINEUPS-01, RP-PUBLIC-MATCHUP-DETAIL-63, RP-FULL-CONTEXT-MODEL-78. No acceptance checkbox changes.

Previous production diagnostic: 50947916626 found 2,035 NFL context lookups but zero exact positive official roster claims. The first-Git official game-day roster and explicit official starting-lineup archive directories were absent. No complete positive active roster is established, and dated gamebooks published after games are not eligible as pregame proof.

Source investigation: the actual Dec 21 NFL.com article at https://amp.nfl.com/news/patriots-qb-tommy-devito-active-monday-night-chiefs was published 18:46 ET, and explicitly describes a quarterback as active to start for the named team against the named opponent. The current collector's discovery regex excludes standalone active and QB slugs, while the body regex misses the active-to-start construction. The article was found after kickoff; it is used only to diagnose the source language, never as newly captured pregame evidence. NFL.com inactives lists are not full active rosters. No source access denial is circumvented.

Changes:
- Prioritize the nearest verified event teams within the existing four-team discovery cap, rather than rotating distant teams ahead of imminent games. Prioritize league/club links naming near-game teams and explicit status in their URL.
- Recognize standalone active/QB/RB/WR/TE slugs and explicit NFL.com active-to-start sentences. Require exact roster player, both teams in the current sentence, exact event, publication within six hours of kickoff, actual observation and readback before kickoff minus 15 minutes. Conditional, adverse, unrelated-team and stale statements do not become positive evidence.
- Archive exact raw public article bytes only when a claim is matched, in restricted R2 under the existing news prefix; re-read digest and reparsed article before allowing new source-backed research claims. Historical legacy packets remain labelled separately. The first-party announcement is still evidence of a reported active status/starting role, **not** a signed complete active roster, participation, a medical clearance or a qualified probability; existing official roster and qualification gates are unchanged.
- No new schedule, extra provider calls per invocation, source access bypass, or paid requests. Use existing serialized role source workflow.

Seven targeted local tests pass. Actual pregame source receipt and positive full roster verification remain pending. Role run 50953187207 remains queued at its archive job at the check; PR #1351's role regression passed and full suite was still running. PR #1352 coordination merged 5ac62a27. Qualification artifact 2026-12-22T02:57:55Z retained 31 snapshots and 215 rescores, zero qualified/calibrated slices and 38,494 conflicting forecasts. No new approval based on an article or code tests.
