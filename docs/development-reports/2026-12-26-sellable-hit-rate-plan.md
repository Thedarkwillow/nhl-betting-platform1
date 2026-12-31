# Plan: a hit rate people would pay for (2026-12-26)

Requested by Willow. Tasks: SELLABLE-HIT-RATE-PLAN, EARLY-LINE-WATCH, RP-GOBLIN-PROBABILITY-129, RP-QUALIFICATION-ARTIFACT-130.
Research and planning only. No gate, frozen model, archived forecast or live delivery changes.

## Where we stand

**No slice is ready to sell.** Nothing yet shows a proven hit rate above what the payouts need. The best lead is NHL
Standard props picked at the opening line, and it is still a small sample.

| What we could publish | Hit rate | Needed | Verdict |
|---|---|---|---|
| NBA Standard, 6 and 9 AM baseline forecast | 49.9% (12,712) | 53.5-57.7% | Coin flip |
| V1 strong leans, NBA Standard, at the opening line | 51.0% PrizePicks (1,528), 52.6% Underdog (783) | 53.5-57.7% | Not enough |
| V1 strong leans, **NHL Standard, at the opening line** | **60.4% PrizePicks (144)**, 72.7% Underdog (22) | 53.5-57.7% | Promising, 8 slates |
| V1 strong leans, Underdog NHL lines with changed payouts | 68.7% (824) | about 71% or more at their average 0.75x | Below break-even |
| PrizePicks Goblins, always Higher | 65.7% (24,720) | Depends on each quote | V1 picks 63.9%, so the model adds nothing yet |

A strong lean is a V1 probability at least 10 points away from 50%. Its 95% interval on PrizePicks NHL is 54.1% to
65.5%, resampling whole slates. The first row is the baseline forecast in `standard-calibration-research.json`.

### Correction to the December 22 early-line report

That report said V1 hit 71% on Underdog NHL Standard. **Those were mostly not Standard lines.** Underdog's `balanced`
line type also covers lines that pay a changed multiplier, and the script counted all of them as Standard. Split
correctly (run [51923471867](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51923471867), December
13 to 26, 30,621 graded opening lines):

- **Changed-payout lines:** 68.7% hits at an average 0.75x. Hit rate times multiplier is 51.4%, the same as a 51.4% pick
  at full payout.
- **True Standard lines:** only 180 in eight slates, 56.7% for every V1 lean.
- **Underdog NBA:** the 58.7% strong-lean figure falls to 52.6% on true Standard lines.
- **Lines that later moved:** the 58-60% figures needed to know the move in advance. Taking V1's side instead hits 54.6%
  at the PrizePicks NBA opening line and 50.6% at the last line. Early is better, by about four points on the 41% of
  lines that move, but not enough alone.

## What the payouts require

Break-even hit rate per pick, with full-payout picks, no ties or voids, and picks that don't affect each other:

| Entry | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|
| PrizePicks Power | 57.7% | 55.0% | 56.2% | 54.9% | 54.7% |
| PrizePicks Flex | 61.8% | 57.7% | 55.0% | 54.3% | 54.2% |
| Underdog Standard | 53.5% | 53.6% | 53.7% | 54.9% | 55.3% |
| Underdog Flex | not listed | 55.4% | 55.6% | 54.7% | 53.8% |

Sources: [PrizePicks base rates](https://prizepicks.com/help-center/payouts) (updated December 10, 2026) and
[Underdog payouts](https://help.underdogsports.com/en/articles/13780101-pick-em-standard-flex-entry-payouts). This plan uses
54.3% as the bar, the 5-pick PrizePicks Flex figure.

Goblins pay less, and we have no payout feed. In the one mixed slip on record (three Goblins and one Standard, 2.5x) each pick had to
hit about 79.5%. V1's 80-90% Goblin group hit 80.3% on 2,105 offers. **High Goblin hit rates can look sellable and
still lose money**, so a Goblin record must never be advertised without its payout.

## The plan

### 1. Judge every slice by payout, not hit rate alone (this week)
- Show hit rate, average multiplier and payout-adjusted hit rate (hit rate times multiplier) together for Underdog.
  Label Goblin payouts as unknown.
- Add this to the qualification report as information only. The gate stays as it is.
- **Done when:** the published report shows it for every Underdog slice, and no summary quotes a priced line as Standard.

### 2. Test one fixed NHL opening-line rule on new games (starts now)
- **Rule, fixed today:** frozen V1, NHL, PrizePicks Standard or Underdog lines at exactly 1x on both sides, the first
  line seen with no polling gap, V1 at least 10 points from 50%. Take V1's side.
- Only games from **December 27** on count. The rule came from looking at earlier results, so those cannot prove it.
- The watcher already archives these forecasts before games. No new collection or cost is needed.
- The same prop on both platforms counts once, using PrizePicks.
- **Pass:** at least 300 graded picks over 15 slates, with the slate-clustered lower bound above 54.3%.
- **Stop:** the hit rate is below 54.3% after 300 picks. In between, keep going to 600 picks and decide then. The threshold
  does not change midway.
- At about 20 picks a slate, 300 picks takes roughly 15 NHL slates, so **mid-January at the earliest**. If the true rate is
  60%, clearing 54.3% takes about 284 picks. Clearing the 2-pick figure of 57.7% takes about 1,743.

### 3. Publish a small card, not a board (after step 2 passes)
- At most five picks a day, one per game and one per player, only from passed slices. Some days will have none.
- **A top-five list does not help by itself.** Taking V1's five strongest Standard leans each slate hit 47.1% on
  PrizePicks (24 of 51) and 51.0% on Underdog. The slice has to be good first.
- **Done when:** every card is archived before its first game and matches its graded record exactly.

### 4. Find a real NBA signal (January)
- V1 matches the later direction of 69% of moved PrizePicks NBA lines, yet wins only 54.6% of them. Build a separate
  challenger that predicts the move itself from opening lines, using only data available at that time.
- Until it passes on untouched slates, treat NBA Standard as research, not picks.
- **Done when:** it beats both V1 and a 50% forecast on Brier score over 10 or more untouched slates and 300 or more
  picks, with its lower bound above 54.3%.

### 5. Prove that late news helps (from December 27)
- The context coverage thread owns the inputs. This plan only needs its result: the same offers, morning forecast against
  near-game forecast.
- Report how many morning picks were withdrawn for a scratch or goalie change, and how those would have done.
- **Done when:** the paired Brier difference is below zero with its 95% interval, over 10 or more slates. The latest V5
  test was +0.0023, slightly worse than V4, on five slates before these inputs existed.

### 6. Calibrate, then open the record (mid to late January)
- Calibration needs 20 training slates plus 10 held-out ones. NBA and NHL have 10 to 13 and NFL has 7, so 0 slices are
  calibrated today. NFL may not get there this season.
- Then publish a page with every card pick, its posting time, line, payout and result, losses included.

### 7. Charge only after all of these are true
1. At least 300 card picks since the rule was fixed, over at least 45 slates.
2. The slate-clustered lower bound of the payout-adjusted hit rate is above 54.3%.
3. The slice passes the existing gate and independent calibration.
4. Every pick is public with its original time, and none is removed.
5. Commercial use of each data source is confirmed (BIZ-01, P02-11). Current clearances cover research and publishing
   derived results. They do not settle a paid product.

At five picks a day, 300 picks is at least 60 slates, so **a hit-rate claim is realistic around March, not January**. A paid
research tool (line movement, alerts, matchup context) does not depend on a hit rate and could come sooner, once
condition 5 is met.

## The best lead in each other sport

Willow asked for the same picture for NBA, NFL and esports. Standard lines, against the same 53.5-57.7% break-even range.

| Sport | Best lead | Hit rate | Why it is not proven | First step |
|---|---|---|---|---|
| NBA | V1 strong leans on Underdog at the opening line | 52.6% (783) | Below break-even | Step 4, a model that predicts the line move |
| NFL | V1 on kicking points, morning boards | 61.6% PrizePicks (318), 61.9% Underdog (239) | Seven slates, few kickers, the same props on both platforms, and V1's probabilities are worse than plain history (Brier 0.249 against 0.237) | Track V1's side unchanged on games from December 27, one line per kicker and game. At most 32 kickers a week, so it cannot reach 300 picks this season |
| Call of Duty | Lower on kills | Always Lower 66.0%, the model 58.6% (191) | About 10 matches, overlapping maps, and the model loses to always Lower | Track always Lower beside the model when league play resumes |
| Valorant | None | Model 55.0%, always Lower 55.4% (289) | The model adds nothing, over 28 matches | Keep grading, no tuning on these rows |
| CS2 | None | 236 graded, Brier 0.2408 | About 25 matches, held from the qualification report until team identities are confirmed | Clear the identity hold |
| Dota 2, LoL | None | Nothing scored in the qualification report | Dota results are not verified yet, LoL has no forecasts | Finish Dota grading |

## Where the evidence is thin

- The NHL lead is 144 PrizePicks picks over eight slates, chosen after comparing several slices. Some of it is
  probably luck. On December 22, the latest NHL slate, it went 19 of 30.
- NHL had no games December 23 to 25.
- NFL has five to seven slates, too few to judge.
- The published opening line may not be available to every user, and lines can move before anyone acts.
- Esports lines being softer is still an assumption. The graded samples are too small to show it.

## Reproduce

`scripts/preview/early-line-edge.cjs`, with tests in `test/early-line-edge-preview.test.cjs`. It reads the restricted
archive and logs counts and rates only. For step 2, use `EDGE_RULE=nhl` or read the Monday
`nhl-opening-line-rule.yml` run (added December 31; a prop on both platforms counts once). The branch-only workflow that ran it is not merged. Other figures come from
`data/model-qualification.json` (07:57 UTC), `data/standard-calibration-research.json` (08:21 UTC) and
`data/tier-challenger-research.json` (04:18 UTC), all December 26.
