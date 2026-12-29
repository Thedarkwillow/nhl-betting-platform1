# NBA line-move model: first result (2026-12-26)

Requested by Willow. Task: NBA-LINE-MOVE-CHALLENGER, step 4 of the sellable hit rate plan (PR #1610).
Research only. No gate, frozen model, archived forecast or live delivery changes.

## Result

**The model predicts line moves well, but its picks are not proven to beat the payouts.** On the later test games its
strongest PrizePicks picks hit 55.9% (179 of 320). The 95% interval is 44.2% to 68.4%, over three slates. Together with the
earlier test games it is 415 of 766, or 54.2%, just under the 54.3% bar.

| Strongest fifth of picks, at the opening line | Dec 18-21 (4 slates) | Dec 22-25 (3 slates) |
|---|---|---|
| PrizePicks hit rate | 52.9% (446), 51.5-60.0% | **55.9% (320)**, 44.2-68.4% |
| Underdog hit rate | 50.4% (246), 44.9-73.7% | 52.3% (241), 45.2-63.2% |
| Both, each prop once | 53.7% (471), 52.3-59.2% | 54.5% (387), 47.4-65.0% |
| PrizePicks lines that moved, share that went our way | 83.1% | 83.0% |
| Same, all PrizePicks lines, model against V1 | 70.1% against 70.9% | 69.6% against 65.5% |

December 24 had no NBA games. Intervals resample whole slates. With three or four slates they are rough and usually too narrow.

### Against each payout (Dec 22-25)

Difference between the hit rate above and the break-even rate, in percentage points. **None is proven**: every interval
reaches below break-even.

| Entry | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|
| PrizePicks Power | -1.8 | +0.9 | -0.3 | +1.0 | +1.2 |
| PrizePicks Flex | -5.9 | -1.8 | +0.9 | +1.6 | +1.7 |
| Underdog Standard | -1.2 | -1.3 | -1.4 | -2.6 | -3.0 |
| Underdog Flex | not listed | -3.1 | -3.3 | -2.4 | -1.5 |

On December 18-21 every entry type was below break-even on both platforms.

## Why good move predictions earn so little

- Knowing the move in advance, with hindsight, hits only 57.8% to 59.8% at the PrizePicks opening line. That is the most this idea can give.
- About 60% of the strongest picks move at all, and about 83% of those go our way. The rest are near coin flips.
- Together that puts the realistic rate near 54-55%, around break-even. The test results agree with that.
- Moves the model called were worth about the same as moves it missed, so it is not finding only worthless moves.

## Other checks

- **Probabilities:** Brier 0.2495 on PrizePicks against 0.2500 for a constant 50% and 0.2618 for V1. It clearly beats V1,
  but not a coin flip (difference -0.0005, interval -0.0033 to 0.0011).
- **The rule "pick when the forecast is at least 54.3%"** selected only 11 PrizePicks picks on the later games, 4 of 10
  right. The model is rarely that confident.
- **Waiting for V1-V4 removes the gain.** Using the frozen forecasts and deciding once they are archived, the strongest
  fifth hit 49.3% (229) on PrizePicks and 46.6% (176) on Underdog. A quarter of opening lines had already moved or gone
  by then. Speed matters more than the extra model inputs.

## How it works

- **Rows:** NBA Standard opening lines (Underdog only at exactly 1x on both sides) seen without a polling gap. 9,254 rows,
  10 completed slates, December 15 to 25.
- **Decision time:** the 15-minute poll that first saw the line. Only ledger events and finals known by then are read. A test
  checks this.
- **Two small ridge logistic models:** will the line move, and if so which way. Inputs are the other platform's line and
  payouts, Goblin and Demon lines around it, combo lines (points + rebounds + assists against its parts), recent results
  and minutes, the player's last closing line, and earlier moves for the player and teammates.
- **Held out by date:** each slate is forecast by models fitted only on games that started before that day's first
  decision. At least three slates and 300 rows are needed first.
- **Tuning:** inputs and settings were written before any result was seen and never changed. December 22-25 was run once,
  after December 18-21.

## The fixed rule from here

- Games from **December 27** on, `drop` mode, strongest fifth (cut-off taken from training rows only), the model's side. PrizePicks is
  the main test. Underdog is reported beside it.
- **Pass:** at least 300 graded picks over 10 slates, the clustered lower bound above 54.3%, and a better Brier score than both V1
  and a constant 50%.
- **Stop:** below 54.3% after 300 picks and 10 slates. Otherwise continue to 600 picks and decide then.
- Inputs and thresholds do not change midway. PrizePicks was made the main test after seeing it do better than Underdog, which is one more reason
  the figures above are not proof.
- `nba-line-move-evaluation.yml` reports it every Monday. It writes nothing and uses no paid data.

At about 100 picks a slate the count comes quickly. The 10 slates take until about January 6 to 8.

## Limits

- Ten slates in total, all from the same two weeks.
- About half of new NBA offers (31,964 of 59,047) had no early forecast identity, mostly unsupported markets or games too far
  ahead, and are left out. This split was not measured.
- Rows count as pickable at the poll that saw them. A person acting minutes later may find the line gone.
- Underdog payout changes without a line change are not recorded, so they do not count as moves.
- Ties are left out of hit rates.

## Reproduce

`scripts/evaluate-nba-line-move.cjs` with `LINE_MOVE_FROM` and `LINE_MOVE_TO`, tests in `test/nba-line-move.test.cjs`. The figures come from run
[51925712594](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51925712594), a branch-only workflow that is not merged.
