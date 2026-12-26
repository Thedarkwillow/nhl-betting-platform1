# V5 live context coverage (2026-12-26)

Lane: claude-models. Tasks: RP-FULL-CONTEXT-MODEL-78, RP-CHALLENGER-V5-124. V5 is in development and is not frozen.
V1-V4, their revisions, archived predictions and qualification gates are unchanged.

## What was missing

Measured on the December 25 07:45 PT production snapshot (run 51809290642, 12,515 V5 rows):

| Input | Rows | Cause |
|---|---|---|
| Defense by position | 0 in every sport | Scored offers carry no position; NBA and NFL finals carry none |
| Pregame injury check | 1,627 (13%) | Checks exist for Standard offers and were joined by exact offer only |
| Underdog price | 0 | The evaluation fits a weight (0.55) for it, but the live paths never passed the value |

## Changes

1. **Listed positions** (`src/v5-player-positions.cjs`, `scripts/v5-player-positions-archive.cjs`). NFL uses committed
   nflverse weekly positions, NHL the listed position in official final box scores, and NBA the position printed on
   archived PrizePicks partner boards. The NBA shot and position collectors on source-rights hold are not used. A
   listing counts from the time it was first known. Conflicting listings leave the player without a position.
2. **Shared injury check.** Another offer of the same player, game and team uses the latest pregame check. A
   ruled-out player makes V5 abstain. The two absence weights were fitted on offers with their own check, so for a
   shared one they are not computed or blended. `not_listed` never means confirmed active.
3. **Underdog price.** Evaluation, snapshot and pregame rescore use one lookup (`underdogPrices`). Live, it applies to
   Standard offers only, the tier it was fitted on. Early-line scoring has no slot clock and is unchanged.
4. **Layer weights need later evidence.** The four layer weights were chosen and kept on the same slates. Each is now
   chosen on the earlier fitting slates and kept only if it lowers Brier and log loss on the later ones, the rule the
   advanced factors already follow. Test slates are not used.
5. The per-opportunity defense factor no longer scores a market that is its own workload (carries for rushing
   attempts), and the NFL quarterback minimum is 10 games instead of 30 rows.

## Evidence

- Read-only production probe, run 51903035152, all 20,536 December 25 frozen rows, checks archived by 09:30 PT:
  1,627 rows had their own check (8%); 16,027 more have a same-player check, 17,654 in total (86%). NHL is lowest
  (2,339 of 4,848) because checks cover a player only when he has a Standard offer.
- Read-only production probe, run 51902829412: 24 NBA boards read, 280 of 281 listed players matched to one official
  id, 222 of 276 in one position group. 5,053 of 6,513 NBA rows (78%) have a position. 373 of 3,201 Standard rows have
  an Underdog price.
- Real archive, synthetic offers: defense by position went from 0 to 3,527 of 4,316 NHL offers and 0 to 786 of 4,130
  NFL offers. Every other V5 input was identical on every offer.

A position is an input for the factor, not the factor itself: opponent and league sample minimums still apply. The
advanced-factor weights stay 0 until their own validation passes, so this adds evidence and not accuracy.

## Not solved here

- Confirmed participation exists only near game time; NHL has no automated official confirmed-goalie source.
- PropLine consensus needs captures at the snapshot clock (0 of 3 lookups on December 25).
- NBA tracking covers the games the source has published. NBA position and shot collectors remain on hold.

## Acceptance

Next 07:45 PT snapshot: `advancedCoverage.positionSpecificOpportunityDefense`, `withSharedDecision` and
`underdogLayer` above zero, with V1-V4 values verified identical. Next V5 evaluation: layer weights report
`confirmed_development_weight` or `no_independent_improvement`. The master roadmap is unchanged until then.
