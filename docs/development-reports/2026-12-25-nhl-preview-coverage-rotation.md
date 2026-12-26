# NHL official preview coverage rotation — December 25 PT

ChatGPT owner-directed full-context recovery. Scope: official NHL preview collector and its regression test only. The prior open PR #646 contains a distinct textual-clock equality change to the lookup and does not repair the date boundary or repeated earliest-eight targeting; this change leaves that lookup intact. Coordination claim files inspected; no active claim on these exact paths at preparation. No change to frozen models, schedules, source policy, request allowance, or roadmap checkboxes.

## Reproduced defects

- Previous-Pacific-date verified preview receipts were entirely skipped, even within the existing two-hour evidence window.
- The collector unconditionally selected the earliest eight of all in-scope games. Subsequent slots could repeatedly pull those same games and omit later eligible ones.

The fix consults retained verified packets and prioritizes events without exact game/team/start scope and at least one recorded status or projected role before refreshing covered games. The existing maximum of eight requests per slot, 16-hour eligible horizon, 15-minute pregame cutoff, refusal/429 stop, immutable digest/readback and adverse-only/role-only semantics remain intact. The reader checks both Pacific dates when the existing age window crosses midnight, and verifies the packet capture date against the storage path.

## Verification

Two deterministic red tests failed on current main (3 passed, 2 failed). After repair the six-case preview test suite passes, covering 10 eligible games across two capped slots, midnight crossing and expiry, no future evidence, exact event identity and disputed scope, immutable slots, and no inference of participation or confirmed workload. The extended slate fixture is synthetic, not a claim that a production slate contained ten eligible games.

The December 25 19:50 PT retained evidence audit (run 51892508711) had no NHL events within the next 16-hour eligible interval. A verified future live source readback and actual offer-level context audit are still required before claiming production improvement. No provider call, paid credit, raw-row publication or model promotion was made by this repair.
