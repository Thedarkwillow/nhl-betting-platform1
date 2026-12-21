# V5 opportunity expansion — 2026-12-20 PT

Development only. No production promotion, performance claim, or checklist completion.

## Added to the existing V5 advanced intake

* NFL: actual play-by-play goal-line (inside the five) opportunities, carry and target shares (team totals reconciled to official finals), prior non-neutral score-state pass/run mix (not a current game-score forecast), signed opponent EPA per recorded dropback and rushing play. Missing EPA, exact location and score-state coverage are not imputed. QB-hit rate requires actual complete observation, not a proxy for pressures or blitzes.
* NBA, NHL and NFL: positive short-rest evidence from a recorded, completed same-team game, with a prior-observed comparison cohort (NBA/NHL <=30 hours; NFL <=120 hours). No inferred travel distance or missing-game-as-long-rest classification.
* All sports: empirical percentiles, one- and half-point upward/downward threshold sensitivity, game-clustered uncertainty intervals for paired factor effects and held-out leave-one-factor-out contrasts on weighted predictions.
* Source: the existing daily nflverse play-by-play capture (CC BY 4.0, nflverse contributors), official final history, and frame-verified normalized archive. No new schedules or metered requests. Existing immutable receipts remain readable; new metrics require explicit new fields.

## Current coverage / remaining source work

Prior integrated research (PR #1305): measured opportunities, usage and pace trend, shot-zone defense, NHL PP exposure/team save rate/shot-on-goal trends, red-zone, air yards, neutral play mix and actual positional matchup. Existing V5 injury-with/without, confirmed goalie and PP role pathways, depth chart, consensus, confidence audit and tier evaluations remain distinct. These are not proof of complete source coverage.

Still need incremental authorized source evidence and backtests: NBA actual with/without teammate usage (not per-minute production proxy), touches, time of possession, potential assists, rebound chances, fourth-quarter/blowout minutes, pick-and-roll coverage, foul tendencies; NFL offensive-line blocking efficiency and position-specific injuries, projected game script, routes and targets per route, pressure/blitz and coverage; NHL individual xG, high-danger chances, shot attempts, exact penalty-kill efficiency and opponent penalty frequency, confirmed opposing-goalie effect, zone-start and travel fatigue. Added same-game co-observed pair dependence for all three sports, bounded matched-pair Brier comparisons of all four direction combinations versus independence, in Standard and alternate-tier held-out reports. It does not change individual ranks or lineup rules. Market-specific calibration has existing research paths; further independent evidence and production qualification remain outstanding.

Do not substitute shots on goal for shot attempts, QB hits for pressures, box-score assists for potential assists, or historical play mix for a confirmed future game script. FTN charting is CC BY-SA 4.0; nflverse documents that derivative models/applications are subject to the same terms. Do not incorporate that dataset in a prospective proprietary paid model without handling those terms; MoneyPuck's freely available data is not a blanket commercial-use license. See https://nflreadr.nflverse.com/articles/nflverse_data.html and https://moneypuck.com/data.htm. No new external tracking source has been claimed verified.

## Evaluation / release gates

Advanced revision v3 intentionally invalidates v2 advanced weights until an archived, chronological fit succeeds. V1–V4 frozen code unchanged. The existing isolated sport/platform/tier/market fit requires at least 300 rows, 10 slates and 30 games on each development partition, positive held-out Brier/log-loss evidence, and production qualification separately. Paired game-cluster confidence intervals and leave-one-factor-out results are development research, not proof of prospective improvement. An old archive with no EPA/location/share fields cannot produce those candidates. Actual post-merge source readbacks, scoring movement with nonzero independently fitted weights, untouched-game accuracy and Discord delivery remain outstanding.
