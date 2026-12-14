# December 14 Pacific pregame and qualification verification

Counts-only evidence for RP-PAPER-DAILY-GRADE-65, RP-CHALLENGER-V5-124, RP-GOBLIN-PROBABILITY-129, RP-CURRENT-01, RP-CURRENT-01-ESPORTS-FIRST-JOIN-01 and PF-43. Existing ownership and roadmap status apply.

## Immutable challenger snapshots

| Run date and trigger | NBA | NHL | NFL | Total | Immutable readback Pacific | V5 matching decisions |
|---|---:|---:|---:|---:|---|---:|
| Dec 13 07:45 [dispatch](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49129691258/job/151129654888) | 1,781 | 698 | 4,618 | 7,097 | 09:02:00 | 0 |
| Dec 13 10:45 [dispatch](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49148837097/job/151190799614) | 736 | 885 | 2,736 | 4,357 | 13:02:56 | 1,054 |
| Dec 13 evening [scheduled execution](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49223054873/job/151429178294) | 0 | 0 | 607 | 607 | 22:17:38 | 107 |

These are retained snapshot rows. The 07:45 snapshot includes 1,253 secondary NBA Odds API thresholds and cannot establish original offer availability. V5 remains unfrozen. The selector accepts context only if the hold document's readback precedes the snapshot clock. The subsequent [scheduled challenger job](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49242627241) was active with both parallel workers successful when checked. Earlier [run 48667347606](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48667347606) returned 8,436 retained rows. The Dec 11 [10:45 dispatch](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48850816485/job/150215496431) returned 10,120, with no matching V5 decisions.

## Grading and recommendation gates

The [01:44 Pacific qualification report](https://github.com/Thedarkwillow/nhl-betting-platform1/blob/ab1dfe920b75611dfa07846447f31442c76ab52b/data/model-qualification.json) read 12 snapshots with 61 V5 pregame rescores and zero qualified slices. Against the [23:55 Pacific report](https://github.com/Thedarkwillow/nhl-betting-platform1/blob/7c1ca5081bfeb5e16d8cd9d1c3c81021ca41769a/data/model-qualification.json), decided PrizePicks NFL Goblins rose from 3,646 to 7,808. The refreshed counts are 1,888 pending and 606 void for that group. NHL has 653 decided and nine void. At most four slates support a traditional market slice against a ten-slate minimum, with a 300-row floor and calibration requirements. Qualification uses exact revisions. The NFL Goblin Always-Higher hit rate is 74.41%, compared with 69.70–71.03% across V1–V5. NHL is 70.90% versus 66.77–71.21%. The report's selected-side results do not independently verify a currently offered side.

The [production-mode dispatch](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49256617329/job/151539814714) verified destination routing, then reported zero eligible candidates and zero sends. Approval still requires fresh exact original side and tier evidence, publication rights, participation and qualified model evidence. This run does not verify automatic recommendation delivery.

## Genuine 06:19 and 09:19 paper calibration

No new in-window scheduled freeze receipt was verified for these slots. The [Dec 2 scheduled 09:19 trigger](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/46902885378/job/143537024601) ran at 06:28 Pacific and returned `not_in_authorized_capture_window` with empty results. A [recent scheduled primary grading run](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49247416038/job/151508700587) is separate evidence. Its PrizePicks Standard full-game 09 cohort shows NFL rushing yards positionShadow Brier differences of −0.00572 against the incumbent and −0.02245 against the hit-rate benchmark (124 paired decisions). NHL SOG shows −0.01067 and −0.01768, respectively (14 decisions). No paired NBA positionShadow or points/made-threes shotZoneShadow result was verified from that run. No scheduled per-market forecast counts, goalie-starter holds, or shot-chart sample sufficiency counts are certified by the grading run.

## Esports

The same qualification report showed 191 COD and 47 Valorant research joins. COD had two nondecided rows. Valorant had 66 clock exclusions, 13 missing grades and 21 missing baselines. Dota 2 had 20 forecast rows without a terminal grade in the join. CS2 and LoL had no forecast archive in the report. The first post-#544 [scheduled Dota archive job](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/46319481389/job/141524186103) already appears in completion evidence. The [newer scheduled job](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49227968532/job/151445097949) again verified digest readback for three games and 30 player-game kills rows, with zero original offers matched. Completed-game evidence alone cannot support an offered map or series grade.
