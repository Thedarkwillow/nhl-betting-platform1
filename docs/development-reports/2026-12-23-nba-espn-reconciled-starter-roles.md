# NBA reconciled historical starter roles — 2026-12-23

## Scope and status

The independent ESPN final / official NBA final reconciliation and starter-index producer were merged separately in #1479. Main full regression run [51348220867](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51348220867) passed. The archive-only consumer changes here are **locally tested, not deployed** as of 06:52 Pacific (protected morning capture window). No additional provider calls, schedules, quota use, frozen-score edits, or changes to qualification.

The current historical role consumer previously relied on the role-packet and reconciled tracking archives. The new consumer adds the existing reconciled ESPN starter-index reader, bounded to existing 24-hour immutable indices for at most 30 upcoming verified NBA teams (four concurrent team reads, no new upstream source requests). It returns only exact five positive historical starters as retained before the as-of clock; it does not supply a current starter claim, roster participation, or complete injury coverage. Existing shot-zone and provider-claim paths are unchanged.

Normalize safe exact canonical NBA event IDs and equivalent UTC clock representations before indexing. Quarantine conflicted clocks across the event, incompatible sets within a team, a third team, and a player appearing as starter for both opposing teams. Reject malformed/unsafe IDs, invalid team codes, non-five-player sets, duplicate players, future or invalid clocks and missing digests. A missing receipt remains unknown.

## Test evidence (local synthetic fixtures only)

Combined producer and consumer targeted test suites: 14/14 passed. A newly added red test reproduced the unsafe acceptance of a starter assigned to both teams; the local fix quarantines the event, including a contradiction in a source alternative that would otherwise be discarded. Independent valid event coverage is preserved. An end-to-end fixture constructs an immutable historical starter packet, rehashes it through the actual archived team reader, normalizes event IDs, and sends its rows through the unchanged V3 model. Six starter and six nonstarter historical games form a supported workload contrast only in the presence of a separate exact current role claim. Without the claim or historical packet the model abstains. Complete injury, positive participation, calibration and approval flags remain false. These twelve synthetic games are not live evidence.

## Follow-through

Refresh main, all claims, open PR file paths and capture window before creating the exact scoped PR. Run applicable hosted checks and verify independently read-back source counts and actual ordinary consumer role/score counts. Keep roadmap and public recommendation qualifications open until nonempty production evidence and independent prospective evaluation support acceptance.
