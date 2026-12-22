# NFL depth-chart candidate — December 20, 2026

Scope isolated from Claude Models' and Infrastructure's claimed files. New modules, tests,
and event-driven research workflow only. No edits to V1–V4, existing V5, watchlist,
morning capture, grading, roadmap or Discord files. No new cron or paid API requests.
Automatic research follows successful main-branch Pregame context holds, outside protected
windows. Checkout and archived reads remain restricted; only counts/digests logged.

## Actual source verification

The actual local adapter was executed at 21:23 UTC against four team-hosted websites.
All returned HTTP 200 and parsed recognized depth tables. New England explicitly labels
its chart unofficial; the chart is role evidence, never participation confirmation.
Detroit actually used repeated Player headers with a blank padded final header; this was
repaired and retested against the genuine source rather than ignoring the failed team.

| Team | Read clock UTC | Parsed position slots | Listed player occurrences |
| --- | --- | ---: | ---: |
| WAS | 21:23:45.684 | 29 | 58 |
| NE | 21:23:49.750 | 28 | 63 |
| MIN | 21:23:53.063 | 28 | 58 |
| DET | 21:23:56.564 | 28 | 56 |

Source response hashes respectively:
- `f39a66424e84b08db2f750c2cbc631a84bb5c0beac98208c783958d2301e3c58`
- `c27641aab3d39ca412caa90db3060c1a0d13e8042a1aa288ad6f5a2b2bbdaca9`
- `e144af7bdc37433b1550a4c031b4e23a21a4aed5fc493caf9a8c86cafeef16ba`
- `8802467a1cf2af1781aac8a18a528e033ea8e256931cdfd596847cfcda069a2e`

The public shortlist generated 20:41:04 UTC included an upcoming player with a
missing published position listing and questionable status. The new decision contract
would hold that offer, not manufacture a role-based probability. A second actual
upcoming case has a second-listed player and fewer than eight positively documented
same-season receiving-workload appearances on the public game log; hold for review.

## Actual workload comparison, not a prospective qualification result

Using 13 actual team-published finished game rows through December 13 and two real
archived upcoming Standard thresholds in the December 20 shortlist, the exact new
unfitted workload comparison function was run locally: one Higher score changed
from 0.733333 to 0.747369 (+0.014036); a second Higher score changed from 0.333333
to 0.311310 (-0.022023). The second row's Lower mass changed from 0.666667 to
0.688690. Both are the same NFL player's market observations and not independent.
Recent three game opportunity mean 32.6667, preceding ten mean 33.2.
These are not the frozen V4 probabilities, not calibrated, not proof of predictive
improvement, and not full production R2 readback. Actual public team game logs
were manually reconciled to the exact current offer thresholds for this calculation;
the production entry point instead consumes only verified authorized history
and exact frozen offer/event identities. No synthetic rows were used for the
reported source audit or empirical changes; unit-test fixtures are separate.

## Source/consumer contract

Archive exact source-derived roles, digest, readback time and exact current event
identity in the existing restricted morning namespace. Preserve distinct position
slots and co-ranks; resolve higher-ranked peers by exact roster identity. A listed
starter is not confirmed active, and a higher-listed absence is not evidence of
confirmed promotion. Use target-specific recorded opportunities; require valid
completed game receipts, same player/team/market, unique nonconflicting prior
events and at least eight appearances before the research probability pair.
All new candidate rows remain held and qualification-ineligible. Unsupported
markets, missing or ambiguous roles, and stale or conflicting identity never
become positives. No assumption that a reserve is automatically an Under.

Outstanding: hosted CI, first timely restricted archive readback and paired grading,
historical depth-role snapshots, independent multi-source rank conflict ingestion,
and existing V5 / all-model publication-gate integration (coordinate claimed files).
No roadmap checkoff or model promotion based on this report.
