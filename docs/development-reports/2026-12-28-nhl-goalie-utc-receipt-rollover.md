# NHL goalie role receipt UTC rollover — 2026-12-28 PT

## Verified defect and scope

The shared lineup history reader examined only the current UTC date's
`morning/goalie-saves-paper-v1/<day>/receipt.json`. During the Pacific evening,
a prior UTC day's exact official starter receipt may have an observation
within the existing four-hour confirmation limit and a readback before the
forecast cutoff, but was discarded merely because the archive partition
changed. The same branch also discarded independently retained prior finals.
Two targeted regressions failed on the original reader.

The reader now selects only the latest eligible receipt from the current
UTC date or (if absent or not yet available at the forecast clock) the
immediately prior UTC date. It does not fall back from a malformed, corrupted,
unreadable, or already eligible current receipt, including one with no
confirmed starts. Existing exact event/player/team/opponent/start clock,
source hash, official source, conflict rules, four-hour positive-claim
freshness, 15-minute cutoff and previous-final gates remain intact.
The receipt and payload digests are rechecked before any evidence is admitted.
Counts-only diagnostics distinguish missing, later, invalid, held and
verified receipt partitions; offset is reported only after verified payload.

## Evidence and limits

13/13 focused tests passed, including the two red-to-green synthetic
rollover regressions, stale/incorrect/conflicting claims, supersession by
an eligible empty packet and payload tampering. No external provider call,
additional quota, schedule change, model change, or qualification approval.
A previously captured goalie-role receipt has not yet been proven present
for today's UTC rollover; these tests are not production coverage. Verify
actual ordinary archive-read diagnostics, count exact goalie claims and
historical rows, and keep all unverified context and eligibility held.
