# Dec 26 PT — NHL PP historical goal-identity rejection diagnostics

Task: NHL power-play workload / V5 context; parent acceptance remains open.

## Actual evidence
Models' [NHL power-play history run 51924331893](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51924331893) completed at 01:18 PT. Collector reported 600 candidate games, 248 existing special-teams games, 334 stored game receipts, 166 reused retained source triples, 558 source requests and 18 rejected games (all `nhl_pp_goal_identity_roster`). These are collector counters, not independently graded forecasts or confirmed current PP units. The rejected raw source triples were written before parsing when fetched (the other path reads already retained workload triples); no repeat provider calls are needed to diagnose them.

The shared strict parser previously returned a single roster error for all scorer and assist ID mismatches. It now attaches only allowlisted categorical failure details: invalid player ID, other skater team, unlisted, and box-only goalie claims for same/other/ambiguous teams, separately for scorer and assist. The first rejected scoring participant is counted, without any player/team/event identifiers. Every previously rejected row remains rejected; a box-only goalie claim is not independent evidence of identity or permission to assign a skater PP point. The actual 18 failures have NOT yet been split into these categories.

## Verification and follow-through
Red regression failed on exact main parser (missing reason). All 33 local targeted parser, workload, schedule and collection-scope regressions pass after the shared diagnostic addition. Models owns the separate NHL PP historical collector and reader. Request an archive-only replay of the 18 retained rejected triples with exact raw digests, actual availability clocks and this shared categorical counter, never retrying the source merely to obtain the diagnostic. Historical collector must also validate and preserve the raw fifth shootout scoring bucket; its current unconditional clearing of all fifth-bucket goals before shared parsing is not independent proof of a valid shootout tiebreaker. Validate canonical roster/clock/source proof and immutable readback, no old forecast modification or qualification changes. Source coverage is not validated V5 improvement.

No additional pulls, paid requests, schedule changes, model-gate changes or new source rights. Parent roadmap remains open.
