# Dec 20 full-context Discord release handoff (development, not deployed)

Owner direction: apply all requested context factors to NBA, NHL and NFL
Standard/Goblin picks going to Elite Strikers Discord, regardless of model. Guard
qualified PrizePicks and Underdog suggestions separately; do not broaden
Underdog publication rights. Do not change frozen V1–V4, incumbent V5,
immutable predictions, historical grades, new-offer/line-change observations or
results records. No extra scheduled task or source spend.

## Main code findings

- Production `scripts/discord-bot-destinations.cjs` had an NFL-only strict
  proof gate, while NBA/NHL could rank the archived context score even when
  positive participation was unverified. Qualified recommendations used a
  separate model approval format without full-context scoring proof.
- Existing archived context actually contains history, H2H, verified specialists
  (team/position defense, NFL weather, selected NBA shot zones) and historical
  workload; the separate lineup challenger computes a real probability
  distribution relative to that baseline.
- The two earlier Dec 20 local checkpoint patches must be reconciled and
  integrated first: multisport lineup context, then selected PropLine source.
  Their lineup-conditioned score is research only. The current implementation
  explicitly reports false full injury and positive participation coverage.
  PropLine confirmed lineup status is secondary evidence, not actual
  participation or complete injury clearance. Current packets do not contain
  a verified exact-line sportsbook consensus receipt and fitted nonzero
  sport/market/tier weight.

## This checkpoint

- New model-agnostic `src/discord-full-context-gate.cjs` reads the exact
  digest-verified restricted packet at the original quote clock. Requires
  relevant actual score inputs, fresh exact offers, positive participation,
  current lineup and injury coverage, a genuine projected-workload/scored
  redistribution distribution and independent exact-line sportsbook prices.
  NFL official QB/offensive-line/participation checks are preserved. For
  scoring-sensitive NBA composite markets, shot-zone coverage must be real.
  Requires >=5 head-to-head games and >=20 exact-market historical games.
  The prospective acceptance criteria still require validating weights.
- Current NBA/NHL/NFL watchlists use one common gate, rank and record the
  recalculated research score (not the archived baseline), and reject incomplete,
  conflicting, expired or mismatched evidence. Final production delivery also
  blocks unadmitted ranked items immediately before sending. Raw observations
  and results remain separate. Replay exercises the same delivery route.
- Existing approved individual-prop schema cannot certify the same
  full-context **calibrated** score, and an uncalibrated archive may never
  qualify it. Production deliberately withholds those suggestions for all
  models and platforms pending approved model-specific receipts. Other sports
  must not pass traditional-sport checks; implement their own verified context.
- Current source producers do not emit complete coverage/consensus fields.
  The new contract for `lineupCoverageDigests`, `injuryCoverageDigests`,
  `currentLineupVerified` and `fullContextSportsbook` is a dependency for
  a real producer, not evidence that those sources are live. The new gate
  is expected to hold incomplete picks. Do not set these fields true based on
  presence of a lineup list; derive from exact source receipts and complete
  current roster/injury coverage. The consensus must be based on actual
  matched two-sided quotes from >=2 independent books, with timestamps and
  immutable source digests. Fit and test nonzero weights on separate earlier
  slates by sport/market/tier; do not copy a pooled V5 fit blindly. If the
  score is not calibrated/qualified, label its research watchlist separately.
  No fabricated odds, estimates or status clearances.

## Validation and safe release

47/47 local Node tests passed on current main source files plus local patch:
19 common gate tests (synthetic complete/partial evidence, NBA NHL NFL both
tiers/sides, score movement, tampering, stale packets, sportsbook weight and
quote failure, all V1–V5 recommendation paths held), 28 existing Discord
regressions updated to generate proof-admitted fixtures rather than bypass
the new guard (actual real bot transport was not invoked). Existing
routing/dedup, watchlist caps, grade routing, record before next send and
expired capture-window exception regressions pass. Local subset is not the
full repo suite. No source HTTP calls, Discord posts, paid calls, remote DB
writes, or production validation were performed for this patch.

Current 08:50–10:40 PT protected morning capture, plus active Infrastructure
claims on Discord/board intake tests and Models claims on V5/sportsbook work.
The patch is a proposed owner-lane integration. Re-read AGENTS/master/roadmap,
coordination and actual current open PRs; reconcile any overlapping files,
apply the earlier two Dec 20 patches, then this patch on scoped branch,
run whole repository tests, open/coordinate reviewed PR(s). Do not merge as
the monitoring task or bypass active ownership/review; no new automation.
Preserve prior frozen models and obey safe windows.

Acceptance is **not** just a passing regression or all picks being held:
1. Verify real authorized source readback and independently confirmed
   identities, rosters, status coverage, role changes for every NFL position,
   NBA starters/bench and NHL forwards/defensemen/goalies, both teams; never
   infer absence/participation from omission. Recompute under changed and
   unchanged lineup inputs; record paired nonzero score movements, no-op
   controls, and per-sport/per-market/tier coverage.
2. Connect real sportsbook consensus (existing appropriately permitted public
   archive, no new credits) and validated sport/market/tier weighting, verify
   actual full-context scoring data, including all required history and
   matchup components. Reconcile `multisport-board-model-intake.cjs` so
   restricted bytes contain the real verified context fields. Verify current
   full-context cohort qualification and exact model-specific calibrated
   prediction evidence for qualified delivery; never relabel the challenger
   as a qualified V1–V5 prediction.
3. Confirm periodic source ingestion and same exact scoring receipts for
   every production selection, including lineup/injury changes invalidating
   stale picks. Audit all Elite Strikers Discord production send paths (both
   platforms and destination routes). Verify actual Discord delivery/receipts
   and record score and provenance for every ranked sent prop, and confirm
   incomplete/expired data cannot send. Persist counts and evidence in a
   separate GitHub evidence document, not the checklist roadmap.
4. Run independent historical/out-of-sample tests (Standard top 1/5/10/20%,
   four distinct-game picks, higher/lower separately, Goblins separately),
   no claims of 60% performance without actual results. Keep ongoing tasks
   open until verified production; report the concrete remaining coverage.
