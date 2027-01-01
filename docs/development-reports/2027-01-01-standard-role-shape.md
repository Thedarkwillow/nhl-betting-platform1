# Why Standard sits near 51%, and the NFL repair (2027-01-01)

Requested by Willow. Tasks: RP-FULL-CONTEXT-MODEL-78, NFL-04 (both stay open). Research only: V1-V4, archived forecasts,
qualification gates and live delivery are unchanged. V1 and V2 stay as they are for Goblin research.

## Why it is stuck
1. **Baseline forecasts overstate confidence.** On unique graded Standard offers they claimed 60.3% in NFL and hit 50.8%
   (8,076), and claimed 58.8% in NBA and hit 50.2% (19,299). Source: `data/standard-calibration-research.json`, 18:26 UTC.
2. **V1 and V2 misplace the midpoint of NFL yardage.** Above an expected value of 15 they use a symmetric curve centred on
   the average. Yardage is skewed, so its average is above its midpoint. On real PrizePicks lines V1 gave receiving yards a
   58.0% chance of Higher. It happened 51.2% of the time.
3. **Most NFL training rows are not about the role.** Every player with any touch is included, so 88% of passing rows are
   zeros from players who do not pass.
4. **The offered lines are good.** Once confidence is corrected, most Standard picks are close to 50/50.

The midpoint fault is specific to NFL: on December NBA and NHL games against lines built from recent form, V1's average
probability was within about 2.5 points of the result in every market checked.

## The repair
`src/role-shape-model.cjs` keeps V1's features and ridge. It trains only on players who hold the role, takes P(Higher) from
the observed spread of comparable games, and abstains when the player does not hold the role. A second step shrinks toward
50% by a slope learned from earlier slates.

## Result on real graded lines
Read-only replay, run 53188749571, November 29 to December 31. Each slate used only finals known at its first forecast clock.
V1 was refitted by the same replay on the same offers. Intervals are 95% and resample whole slates.

| NFL Standard | Offers | V1 hit | New hit | V1 Brier | New Brier | New, shrunk |
|---|---|---|---|---|---|---|
| PrizePicks | 3,150 | 52.3% | 52.1% | 0.2646 | 0.2587 | 0.2493 (2,770) |
| Underdog | 2,918 | 51.4% | 53.1% | 0.2660 | 0.2590 | 0.2493 (2,648) |

| At least 10 points from 50% | V1 | New |
|---|---|---|
| PrizePicks | 53.7% of 1,485 (49.8-57.7) | 54.0% of 1,235 (51.7-56.4) |
| Underdog | 52.7% of 1,257 (50.2-55.5) | 54.1% of 1,171 (51.7-56.7) |

- A coin flip scores 0.25 on Brier. The shrunk version is just under it and claims 51.6% where it hits 52.0% (PrizePicks)
  and 53.2% (Underdog), so it is honest about a small edge.
- **The hit rate gain is small, and none of it clears the 54.3% break-even with certainty.** PrizePicks overall did not improve.
- Many props are on both platforms, so the two rows are not independent evidence.
- About a quarter of offers get no forecast because the player does not hold the role.

## Forward test, fixed now
Rule `nfl-role-shape-v1` (`src/role-shape-rule.cjs`): NFL Standard, games from January 2, model at least 10 points from 50%,
one pick per player, game and market, PrizePicks first. `role-shape-forward.yml` archives forecasts before games at 07:55 and
10:55 PT and grades them on Tuesdays. It is judged at 300 and 600 picks on at least six slates, with the slate-clustered
lower bound above 54.3% to pass. Playoff games are reported apart. Nothing is sent to Discord.

**Acceptance still open:** the first scheduled run on main archives January 2 forecasts, and the first Tuesday report reads them.
