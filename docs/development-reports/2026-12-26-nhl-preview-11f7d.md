# NHL official preview 11-forward / 7-defenseman shape (Dec 26, 2026)

Tasks RP-LIVE-LINEUPS-01 / RP-FULL-CONTEXT-MODEL-78. Scoped coordination #1626, current main parser blob 826895cca3b3b34cd121e52b82762a012d3a6c54. The ordinary reader previously required exactly 9 groups (12F, 6D, 2G). An explicit 11F/7D lineup with a two-player fourth forward line and standalone seventh defender had ten groups and dropped the entire team's projection.

- On an offline two-team fixture, the unchanged parser returned 20 roles vs 39 expected (7/8 tests passed; new shape test failed).
- Accept only the exact usual shape and the exact 11F/7D shape; all twenty identities, positions, adverse flags and uniqueness remain mandatory for either shape. Assign 19 roles for the short-forward side, because the separately listed seventh defender has no proven pair. Never infer that defender's role. Repeated same-team headings are ambiguous and fail closed for that team.
- Original match, team, article timestamp, positive-participation and workload authority gates remain unchanged; the collector, readback schema, schedules, archives and V1–V5 forecasts are not edited. A projected goalie/line is not a confirmed starter or PP unit.
- 8/8 standalone targeted Node/Python tests passed after the fix, and Python compilation passed. No source requests (fixture only). Preserve old collector regression via hosted full suite.

Production acceptance remains pending: next ordinary existing collector slot must show an independently verified source/readback and the count of projected roles. No new provider request, additional paid usage, manual dispatch, confirmation or roadmap checkoff is claimed.
