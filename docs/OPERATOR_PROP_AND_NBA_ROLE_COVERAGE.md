# Operator prop and NBA position-defense coverage

## NBA historical source and model boundaries

The [February 6, 2026 Milwaukee team notes](https://www.nba.com/gamenotes/bucks.pdf?id=1045814) have an explicit five-position table for 49 earlier regular-season games. The link rotates to a newer report, so the archived indexed February document was used for the review. The public input contains only derived NBA event/player identifiers, dates, teams, scores and role codes. The input SHA-256, document date and conservative use-after bound are pinned. No provider PDF, transcribed names, subscriber data or screenshot is stored.

Game assignment was made by date, team, opponent, home/away and scores, not ordinal alone. Within each matched game, match names uniquely among starters verified by both game boxes, require native broad-role agreement and accept an entire source lineup only if all five players match and are different. Ten rows were dropped for unmatched game/score or role conflicts. The loader rechecks assignments against the official and ESPN crosswalk during replay and fills only missing detailed roles. This adds source-listed historical starting assignments, not an in-game defensive matchup, reserve position, live lineup or prospective rule. Team-note roles are excluded before the conservative document date bound in the backtest. First collection time still governs any genuinely frozen use.

The model keeps strict detailed-position windows separate from broad G/F/C starter windows. Broad windows appear only when no detailed window qualifies and use the same prior-game, target-player exclusion and sample requirements. Broad windows are a separate challenger input, not a league rank or proof that the player's position is known. The affected seasons and team samples cannot complete the league-wide five-position requirement. For a targeted paired replay use:

```sh
python scripts/nba-nfl-expanded-market-models.py nba --only-market twoPointersMade --no-nba-team-notes
python scripts/nba-nfl-expanded-market-models.py nba --only-market twoPointersMade
```

The NFL exact full-game line interface now accepts whole-number targets, including receiving targets at 3. The canonical receiving-target label is mapped to the archive’s native target count, while odds evidence retains the original market key. Higher, Lower and equal outcomes use separate counts. Equality does not certify any operator push, void or payout. This is not a new live line or a route count.

## Every offer must be counted, including unsupported offers

`node scripts/audit-operator-prop-research-scopes.cjs <authorized-local-archive> [...]` can read existing restricted morning board readbacks or an array of normalized offer scopes in a restricted runner. This offline audit makes zero requests. It reports one bucket per observed platform and sport/title plus an explicit unobserved list. Outputs contain aggregate counts and canonical recognized scopes, not raw offer IDs, prices, labels, player names or line values. Inputs and raw rows stay restricted. This is usable without editing the scheduled captures.

The audit reuses the NHL and NFL market registries, the NBA full-game shooting challenger keys and the modeled market families for every supported esports title. Unknown labels and missing or conflicting periods remain explicit. Map sequences and COD's mode/edition can never fall back to match-wide history. A mapped scope still needs verified athlete/event identity, rules, original offer, compatible historical statistics and held-out forecasting evidence. Preserve a separate exact-component gate for combos. No qualification is inferred from code recognition, fixtures, incomplete files or absence from the audit inputs.

Next acceptance steps are league-wide exact NBA starting and reserve role evidence, and replaying full authorized PrizePicks and Underdog archives with the canonically scoped result adapters. Never count broad roles as detailed coverage or report a complete board from metadata or a backup sample.
