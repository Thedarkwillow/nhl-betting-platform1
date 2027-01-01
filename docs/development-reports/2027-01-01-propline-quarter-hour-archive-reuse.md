# Exact sportsbook consensus archive reuse — January 1, 2027

Task: RP-FULL-CONTEXT-MODEL-78 / RP-CHALLENGER-V5-124 — existing ChatGPT historical receipt/readback claim. No model promotion.

Latest public evaluation, generated 2027-01-01 13:19:57 UTC: 272 distinct applicable clocks, 180 requested, 92 omitted by the exact-clock cap. 180 unavailable, zero retained and zero matched. Receipt dispositions: 692 missing (NBA 240, NFL 244, NHL 208), 28 retained but stale (NBA 8, NFL 4, NHL 16). These cannot be rescued by alias changes or by admitting future/stale prices.

## Narrow repair
The prior budget counted distinct timestamps even when all looked for the same quarter-hour immutable archive receipts. This unnecessarily excluded additional eligible cutoffs and repeated archive I/O. Group the existing 180-unit budget by sport and quarter-hour; keep a second ceiling of four exact-clock evaluations per budget unit (720 at default), six workers and 32 MiB/4096-entry per-evaluation byte cache plus shared in-flight reads. Each exact timestamp is still separately validated with the unchanged reader, identity checks, digest checks, two-sided price checks, 30-minute age, 15-minute pregame cutoff, supersession, and exact-line match. Missing/stale/late/corrupt data cannot be revived. Diagnostics distinguish candidate/requested quarter-hours, physical archive reads and reused reads; counts of reader dispositions remain per exact-cutoff evaluation, not distinct archive files.

Three new tests demonstrate formerly omitted exact cutoffs in one quarter, one physical read per immutable fixture key, refusal of late receipts, exact freshness and empty-snapshot supersession, and bounded dense versus distinct clocks. All ten focused tests passed locally. This is an archive-only optimization, not new PropLine collection, paid credits, source access, frozen prediction edits, or proof of nonzero matching.

Acceptance remains outstanding until hosted CI and the ordinary scheduled V5 evaluation produce actual verified readback diagnostics. Source delivery is still the main blocker if every quote remains missing or stale. No retrospective use of post-cutoff quotes.
