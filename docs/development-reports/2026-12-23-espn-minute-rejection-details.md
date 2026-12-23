# ESPN minute rejection detail — 2026-12-23 UTC

Task: RP-CHALLENGER-V5-124 / NBA-ESPN-ARCHIVE-MINUTE-GATE. Roadmap acceptance remains outstanding.

Ordinary Dec23 03:35 Pacific evidence: 4,121 official targets, 3,020 already archived, 200 existing bounded requests, zero archived games, 93 generic `espn_box_values_minutes` rejections, nine identity, four box total, six clock rejections. The specific shape of the 93 invalid values is not established. The prior same-UTC-day exact target/digest hold remains unchanged and those held receipts are not retried.

The parser now reports a fixed counts-only structural category for the unchanged `espn_box_values_minutes` rejection (missing, blank, type, nonfinite, negative, fractional string, clock shape/seconds, text). It stores only the category in the existing immutable same-day attempt receipt. Existing receipts lacking that detail remain held and explicitly counted as legacy/unverified detail. No raw values, source expansion, new requests, retries, changes to official identity/box tolerances or model qualification.

Local: 18/18 node tests passed with synthetic archived source fixture, including every reason class and same-day/legacy hold readback. Hosted checks and next ordinary genuine run remain required to identify actual provider shapes; these test counts are not live coverage.
