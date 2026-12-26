# December 25 PT — NHL full-day retained historical preparation

Task RP-LIVE-INJURIES-01 / RP-FULL-CONTEXT-MODEL-78; existing ChatGPT wrapper claim. No schedule, live request or paid-credit change, frozen model or qualification change.

## Actual ordinary readback

Role run [51901913313](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51901913313), archive job 160467624741, 21:21 PT: 18 verified upcoming NHL events, zero near, 11 archive-only eligible and seven outside existing scope. The counts do not establish how many outside were still within 24 hours. PP prewarm probed 24, 11 already retained, 13 missing retained evidence, zero new receipts and zero source calls. Shot profile scan read back 152 games (150 complete), 563 player-team profiles and 31 team-defense profiles. One genuine held-out game, 90 eligible shots and three excluded shots; no full chronological xG player profile yet. No inference of current lineup or unit.

NBA profile run read back 59 games, 844 measured player-games, 78 exact historical starter-team groups across 16 teams. The provider remained on the existing UTC-day historical-shot-rotation quota hold (usage_not_increased), zero requests. Do not retry or delete the claim.

## Repair

The archived NHL scope unnecessarily stops six hours after the first upcoming game and skips later clubs when a near game exists. Existing NHL selectors already support explicit 24-hour retained-only lookahead. Local fixtures reproduce both exclusions. Cover the verified 24-hour archive scope, and in mixed mode expand only via existing hourly NHL and NHL-pp-reuse claims. Original near-game PP and PBP provider collectors run once with unchanged six-hour selection; later clubs use only retained schedule/role/source evidence. One historical shot audit preserves the existing 512-game cap and falls back to original near-game scope if optional late expansion exceeds the cap or cannot read. Existing PP reuse probes and cap remain unchanged. No synthetic data in production.

12/12 focused tests passed; both new regression cases initially failed. Tests also verify the same hourly dedup, held future/late observations, no added live-source invocation, and fallback on optional read failure and cap. No live coverage increase asserted. Roadmap remains open until actual ordinary readback, plus independently qualified evidence for models and full-context delivery.
