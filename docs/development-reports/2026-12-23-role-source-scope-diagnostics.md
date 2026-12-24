# 2026-12-23 PT — role source collection scope diagnosis

## Actual production evidence

Ordinary production [role run 51523225063, archive job 159233111623](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51523225063/job/159233111623), and [51523128801, archive job 159231900224](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51523128801/job/159231900224) returned no_verified_upcoming_events and zero paid requests. The prior log did not distinguish an empty verified current identity receipt from no timely receipt or verified games lying beyond the original collection horizon. This cannot establish that there are no scheduled games, no injuries, or a provider outage.

## Scoped correction

Keep the existing immutable independent identity reader, six-hour near-game plan, next-slate NBA/NHL 24-hour archive-only plan, early NBA injury opt-in, 15-minute cutoff, protected windows and all requests/claims unchanged. Emit counts of distinct readback digests (never the digest itself), verified upcoming games by sport, near-game selection, archive-only selection, and games outside the actual collection scope. Distinguish no current identity receipt, no eligible upcoming game in retained verified receipts, verified games outside the collection scope, and a nonempty collection scope. No source or identity admission is expanded. A zero still means only zero verified events in that scope, not an independently established empty calendar. Existing failure paths remain fail-closed.

Existing ChatGPT claim RP-LIVE-INJURIES-01 / RP-FULL-CONTEXT-MODEL-78 owns the three implementation/test paths; checked all active lane claims and open PR changed paths before development. No other active claimant on these paths.

## Verification

New red fixture reproduced missing reason field; 7/7 targeted tests passed after correction, including early-only trigger, source order, original six-hour scope, receipt missing versus empty versus outside horizon, mixed scopes and counts-only logging. Fixture counts are not production evidence. Ordinary post-merge production readback and actual factor evidence are still required. No model weights, publication gates, source permissions, paid calls, schedule, or frozen outputs changed.
