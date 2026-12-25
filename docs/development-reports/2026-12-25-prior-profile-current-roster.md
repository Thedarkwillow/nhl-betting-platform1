# 2026-12-25 — Current-roster binding for prior-profile evidence

Scope: existing ChatGPT RP-CHALLENGER-V5-124 / RP-FULL-CONTEXT-MODEL-78 prior-profile/common-cohort claim. No frozen prediction, qualification threshold, source quota, schedule, or publication change.

## Reproduced defect and repair

The prior-profile sidecar previously matched original offer key, parent clock, current event and team pair, but did not bind the exact player to the event's current verified roster or require its identity receipt to be observed by the scoring clock. An explicit contradictory parent identity could also survive the key match.

A new regression on the exact main source (blob b40588e5f6ac05b14b4216dd421d44e187f56dd7) reproduced acceptance with an empty roster. Require exact current player/team membership, unique roster entry, timely current identity, and reject contradictory explicit parent sport/event/player/team/opponent fields. Legacy parents without these explicit fields still require the existing exact original offer key and the independent current roster join. Report counts-only identity rejection reasons by sport. Membership is not participation or a confirmed starting lineup.

Local focused suite: 6/6 passing, including existing historical-rate, identity, timing and immutable-readback cases and new NBA/NHL positive and negative cases. Synthetic cases establish a software defect, not the prevalence of mismatched production rows.

## Production observation and outstanding acceptance

At the December 25 morning review, latest completed ordinary role workflow was from December 24 (21:54 PT). No newer successful role receipt was observed. The existing manual recovery was not launched; no additional provider request was made. Current-source and historical starter/bench coverage must therefore still be verified on genuinely eligible ordinary runs.

Acceptance requires a nonempty timely exact source-to-parent sidecar readback and per-sport identity rejection counts, independently graded common-cohort evaluation, and unchanged frozen model receipts. Do not treat roster membership as positive participation, historical workload as a confirmed present role, or local regression counts as live coverage. No roadmap completion is claimed.
