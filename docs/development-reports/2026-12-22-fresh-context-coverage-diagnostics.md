# Dec 22 PT — fresh watchlist context evidence visibility

## Actual observed production

- [51045875985](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51045875985), 03:42 PT: NBA source unavailable; NHL/NFL evaluated, zero lineup-scored rows, zero exact sportsbook pairs, zero verified fits. No new eligible delivery. Counts do not distinguish successful evaluation without timely actionable claims from failed source/scoring stage.
- [51039889193](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51039889193) and [51045754746](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51045754746): 56 additional confirmed research-only messages, not qualifications (NBA 14 Goblin/13 Standard, NHL 23 Goblin/6 Standard). No direct send.

## Scoped defect and repair

The fresh context wrapper discarded the existing lineup scorer's state counts and collapsed exceptions into one unavailable label. Expose only a bounded fixed vocabulary of scorer-state counts, admitted archive input counts and last attempted stage in the existing evidence summary. A successful scorer run with zero scores is distinct from a failed prepare/read/bind/score; empty admitted inputs do not independently establish provider absence or publication status. No raw exceptions, player/event IDs, feed rows, new external reads, scoring formulas, eligibility gates, timing or delivery changes. The conservative source-wide scorer fingerprint may change; no old exact-revision fit can be reused as new proof.

Local red regression reproduced missing diagnostic status. 17 focused offline tests passed after the change (includes source expiry, digest, supersession, bounded retry, no approvals and new aggregate filtering). Two existing cross-module tests require full repository checkout; hosted applicable checks and next genuine ordinary production output remain required. No roadmap completion, paid call, new schedule, frozen prediction change or qualification claim.
