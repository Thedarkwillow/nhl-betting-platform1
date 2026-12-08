# Platform settlement rules audit

Read from the official help centres on 2026-12-08 (UTC). Research settlements in this repository are **independently derived and not platform-confirmed**. Original forecasts and assessments are never modified; participation voids live in a separate immutable chain (`participation/`), and any correction is appended, never edited.

| Topic | PrizePicks | Underdog | Research settlement applies |
|---|---|---|---|
| Did not play | Player who does not play a single second or snap is DNP; the projection is removed whether More or Less was picked ([source](https://www.prizepicks.com/help-center/injuries-and-dnps)) | Pick voided if the player does not participate at all or is marked DNP ([source](https://help.underdogfantasy.com/en/articles/10982402-what-happens-in-the-event-of-a-tie-voided-selection)) | Yes, only with positive independent evidence (below) |
| Basketball inactive vs bench | Same DNP rule | Voided whether inactive or never off the bench ([source](https://help.underdogfantasy.com/en/articles/8923389-what-happens-if-my-player-doesn-t-play)) | NBA: absent from the official box **and** uniquely listed did-not-play in the reconciled ESPN box |
| Hockey | Same DNP rule | General rule: no participation means void | NHL: absent from a complete official gamecenter boxscore (≥18 skaters and a goalie listed for the team) |
| Football | Same DNP rule | Void if officially inactive, or active without a snap (including special teams) | Not applied: no independent inactive/snap source yet; rows stay pending |
| Push / tie | Tie reverts the lineup like a DNP | Tie is a void | Graded as push (exact line equality) |
| Early injury exit | Reboot: More picks only, specific sports and timing | Rescue: Higher picks only, eligible sports | **Not applied** (selection-dependent, needs injury timing); a settled stat line is graded normally |
| Game started / cancelled | Projection left on board after start, or game cancelled/postponed to a new day, is DNP | Picks used after the event starts are voided; Underdog may cancel contests or void projection errors ([source](https://help.underdogfantasy.com/en/articles/10776472-contest-cancellations)) | Not applied automatically; forecasts are frozen before start |

## Reconciliation (run 48185300073 and the audit step)

- Participation evidence records: 38 forecast **appearances** (NHL 20, NBA 18), across the 06:00 and 09:00 slates and both platforms.
- The deduplicated performance report counts unique forecasts, so a forecast offered in both slates counts once. The scheduled audit step (`scripts/audit-participation-settlements.cjs`) publishes the appearance → unique-forecast reconciliation, the split between pre-existing and new voids, and voids by platform.
- Every participation void is a did-not-play/did-not-dress case, which both platforms void regardless of side. No Underdog void depends on a rule that differs from PrizePicks; the audit flags any record whose reason is not one of those two.
