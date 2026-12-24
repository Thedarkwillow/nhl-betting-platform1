# 2026-12-24 NBA official scorer report wrapping and template diagnosis

Task: RP-NBA-ESPN-HISTORY-92 / RP-PUBLIC-MATCHUP-DETAIL-63. Claim #1525 merged 2c1ab219cd76fb67b58330cfbf150a41ff2506c6.

## Actual source observations

- [Run 51558103325, recovery job 159346904357](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51558103325/job/159346904357) at 01:47 PT: twelve attempted NBA quarter archives, zero accepted, all 12 no_scorer_report_pages. The sanitized diagnostic contains the exact header line wrapping at OFFICIAL SCORER'S / REPORT / FINAL BOX. This establishes a real format discrepancy, not that all twelve games share it.
- [Run 51564423495, recovery job 159367928043](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51564423495/job/159367928043) at 02:26 PT: 12 attempts, zero accepted; 11 no_scorer_report_pages and one total_mismatch_rebounds. 101 existing held targets, 12 new attempt receipts. The header sample instead contains %BOX_SCORE_HTML% / %PLAY_BY_PLAY_HTML%, an unrendered template lacking scorer data. A header repair cannot recover absent source content.

## Scoped correction and tests

- Normalize exactly the two observed consecutive official header lines before the existing strict scope/date/table/player/total parser. No generic header synonym, fuzzy matching or source change.
- Count exact unrendered-template placeholders separately when no scorer report is found. The template remains rejected; a valid independent report page is still processed. The new counts-only reason obeys existing attempt-receipt validation and does not shorten holds.
- Both new synthetic regression cases fail on exact old main and pass after patch. 5/5 selected pure local parser tests pass. Existing archive-replay integration test needs hosted CI.
- No source requests, retry or hold deletion, quota, raw publication, frozen model or qualification edits. No real quarter rows are claimed recovered. Require green applicable hosted checks and normal future collector readback. Retain roadmap open until actual graded evidence and prospective qualification.
