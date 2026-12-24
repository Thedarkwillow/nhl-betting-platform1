# Expected NBA starter minutes — restricted research only, December 23 PT

## Observed production gap

Ordinary fresh-context run [51449841822](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51449841822), job 158988244647, at 14:15 PT verified the NBA provider lineup packet with 145 expected starter rows, zero confirmed and zero explicit pregame roster/positive participation rows. It also verified 119 adverse injury records (118 exact official game reports), 120 historical starter team rows and 30/30 verified historical teams; 16 current event role packets were missing. NBA 10,486 lookups, 1,070 lineup-conditioned scored, 954 changed, 8,284 no supported current condition, 475 insufficient workload, 657 held adverse, 5 no baseline. Exact current consensus 1,968 offers, 141 same-score offers/222 exact offered sides, zero positive independent fits. These are not full-context or qualified forecasts.

The normalized expected-starter rows were intentionally excluded from actionable claims by the existing reader. Preserve that exclusion. A separate projection-only readback allows investigating whether measured historical starter versus bench minutes can inform workload research without confusing projection with official confirmed participation.

## Scope

- Reuse the existing verified normalized lineup packet, raw receipt digest and independent identity receipts; collect expected starter rows separately from confirmed/adverse claims. A corrupt injury lane withholds the projections too.
- Require exact NBA event, cutoff, current roster player/team/opponent, complete unambiguous five expected starters in one retained digest; reject late, duplicate, adverse/conflicting inputs. No inferred bench role for a player absent from the expected five.
- Use already-loaded exact final player-game point records with explicitly measured positive minutes and independently retained historical starter roles, never a future record. Deduplicate/quarantine conflicts through the existing history index. At least ten measured appearances and three exact starter and three exact bench samples; conservative shrinkage toward recent mean (starter count / (starter count + 8)). The formula is an unvalidated research hypothesis, not a fitted model coefficient or probability.
- Emit aggregate counts only, per platform/NBA/original tier/market, including projected starter matched, adverse/conflicting held, usable measured history, starter/bench samples and candidate minutes changes. Sample counts are offer-weighted (repeated markets can share the same player-game evidence), not independent observations. No named player, raw provider data or projected minutes are published. No changes to existing score outputs, full-context gate, frozen V1–V4, model admission, qualification, fit policy, provider calls, quota, or schedule. Existing conservative code fingerprint still applies.

## Verification

14/14 focused local tests passed; modified scripts also passed syntax checks. Fixtures only, including previous receipt isolation tests, duplicate/late/wrong roster or event evidence, conflicting historical final/team rows, insufficient workload/role support, adverse teammate and counts-only output. Hosted CI and ordinary immutable production input/readback are required before acceptance. A nonzero estimated workload delta would only demonstrate projection coverage, not validated calibration or confirmed participation.
