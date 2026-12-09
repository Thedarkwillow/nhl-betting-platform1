# Platform settlement rules audit

Read from the official help centres on 2026-12-08 (UTC). Research settlements in this repository are **independently derived and not platform-confirmed**. Original forecasts and assessments are never modified; participation voids live in a separate immutable chain (`participation/`), and any correction is appended, never edited.

| Topic | PrizePicks | Underdog | Research settlement applies |
|---|---|---|---|
| Did not play | Player who does not play a single second or snap is DNP; the projection is removed whether More or Less was picked ([source](https://www.prizepicks.com/help-center/injuries-and-dnps)) | Pick voided if the player does not participate at all or is marked DNP ([source](https://help.underdogfantasy.com/en/articles/10982402-what-happens-in-the-event-of-a-tie-voided-selection)) | Yes, only with positive independent evidence (below) |
| Basketball inactive vs bench | Same DNP rule | Voided whether inactive or never off the bench ([source](https://help.underdogfantasy.com/en/articles/8923389-what-happens-if-my-player-doesn-t-play)) | NBA: absent from the official box **and** uniquely listed did-not-play in the reconciled ESPN box |
| Hockey | Same DNP rule | General rule: no participation means void | NHL: absent from a complete official gamecenter boxscore (≥18 skaters and a goalie listed for the team) |
| Football | Same DNP rule | Void if officially inactive, or active without a snap (including special teams) | nflverse weekly roster status INA → void; status ACT with no offense, defense or special-teams snap while the team's snap list is populated → void. Played (any snap) with no recorded stat → zero **only** when independently verified (below); otherwise pending |
| Push / tie | Tie reverts the lineup like a DNP | Tie is a void | Graded as push (exact line equality) |
| Early injury exit | Reboot: More picks only, specific sports and timing | Rescue: Higher picks only, eligible sports | **Not applied** (selection-dependent, needs injury timing); a settled stat line is graded normally |
| Game started / cancelled | Projection left on board after start, or game cancelled/postponed to a new day, is DNP | Picks used after the event starts are voided; Underdog may cancel contests or void projection errors ([source](https://help.underdogfantasy.com/en/articles/10776472-contest-cancellations)) | Not applied automatically; forecasts are frozen before start |

## Reconciliation (run 48185300073 and the audit step)

- Participation evidence records: 38 forecast **appearances** (NHL 20, NBA 18), across the 06:00 and 09:00 slates and both platforms.
- The deduplicated performance report counts unique forecasts, so a forecast offered in both slates counts once. The scheduled audit step (`scripts/audit-participation-settlements.cjs`) publishes the appearance → unique-forecast reconciliation, the split between pre-existing and new voids, and voids by platform.
- Every participation void is a did-not-play/did-not-dress case, which both platforms void regardless of side. No Underdog void depends on a rule that differs from PrizePicks; the audit flags any record whose reason is not one of those two.

## NFL zero settlements (stricter rule from 2026-12-09)

A player who played but has no row in the official final is settled at 0 only when every check passes:

- participation: at least one snap in the nflverse snap counts for that game;
- market and period: a supported full-game market (receptions, receiving yards, targets, receiving TDs, rush attempts, rushing yards, rushing TDs); others stay pending;
- identity: the player's ESPN id comes from the nflverse weekly roster for that week;
- independent player-level coverage: ESPN's box score for the game is final, lists the market's category for the team, does **not** list the player in it, and ESPN's team total for the market equals our official final's team total (so our player-level final is complete).

Anything else stays pending with its reason (coverage gap, total mismatch, identity missing, unsupported market or period).

## Correction log (append-only)

- **2026-12-09:** 59 NFL zero-settlement records (46 unique forecasts) written on 2026-12-08 checked only that an official final existed for the event and market, which does not prove complete player-level coverage. They are withdrawn from publication without deleting them: the grade publisher ignores zeros lacking `espn_category_absent_team_total_reconciled`, the audit counts them as `withdrawnUnverifiedZero`, and the resolver re-examines them under the rule above, appending new records only when verified.
