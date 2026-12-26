# December 25 PT — carry NHL historical identity quarantine across source fusion

Tasks RP-CHALLENGER-V5-124 / RP-FULL-CONTEXT-MODEL-78 and existing historical wrapper claim. Follow-up to merged #1605. No new source calls, paid usage, schedule, frozen model, grading or qualification changes.

## Actual evidence

[Ordinary special-teams run 51915101576](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51915101576) job 160509043633 at 23:32 PT: five new archived official reconciliations, 956 already archived, 14 official TOI HTTP400, five independently verified Event Summary fallbacks, nine failures (four nonempty fifth shootout scoring buckets, two heading names, two strength reconciliations, one incomplete skater roster), 98 existing bounded requests. Do not infer the nonempty fifth bucket's meaning or retry a denied route. [Specialist archive run 51914491147](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51914491147): 71,393 unique player-game records, 62,550 PP matched and two rejected; historical archive only, not current PP units or fitted forecasts.

[Discord run 51915509733](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51915509733) 23:33 PT: 1,849 Goblin and 1,216 Standard full-context holds, 3,192 different Pacific game-date holds, zero eligible current Goblins, 4 ordinary named observations, no failed sends; no qualified recommendations. Existing PropLine hold preserved. No December 26 current slate acceptance inferred before its date.

## Reproduced defects and repair

#1605 fixed conflicts across retained NHL schedule anchors, but its array omitted the held identity marker. An otherwise complete position packet could resurrect that ID. Role packet rows also checked string clocks and silently discarded contradictory rows, including rows with a competing pair outside today's clubs. The shot collector used a separate array concatenation and could choose one contradictory source by order. Tests on exact main reproduced schedule-to-role resurrection and equivalent-clock roster loss before the fix.

Carry the internal exact identity maps (including null conflict markers) across candidate selection, compare parsed instants and canonical distinct club pairs, and only admit complete 36 unique skaters or the existing independently digest-bound schedule fallback. Incomplete role rows supply identity only, not roster proof. Explicit role conflicts never trigger extra schedule discovery. Use one candidateScope contract for live PP, archive-only PP, strict replay and shot capture/prewarm. Retain near-only live selection and the existing mixed 24h archive-only cap; exclude held IDs discovered during optional expansion even if at cap. Counts only enter reports, not internal IDs. No existing immutable receipt or archive is modified.

32/32 combined focused local tests pass (including the two newly red-green tests and expanded cap/conflict fallback assertions). No actual production conflict occurrence or recovered PP row established by these fixtures. Verify ordinary immutable readback and remain research-only.
