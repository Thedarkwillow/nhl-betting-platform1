# NBA quarter source attempt holds — 2026-12-23

## Actual production evidence

- Manual main history recovery [51282917916 / 158415445846](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51282917916/job/158415445846), completed Dec 23 00:19 Pacific: 12 NBA quarter requests, zero accepted games; 11 `unreconciled:sections:no_scorer_report_pages`, header diagnostics showed scorer-book template placeholders, and one rebound totals mismatch. No paid requests. NHL results in that same job were 21/24 power-play games reconciled, 756 skater rows and seven regulation TOI games/183 rows. These are run counts, not proof of new distinct historical coverage.
- Source inspection identified selection starvation: successful games alone excluded, failed bounded PDFs not retained as attempts, newest games prioritized on each run; multiple native revisions could repeat an identical URL/event/clock within one attempt. Exact local synthetic reproduction showed these conditions. The production logs do not establish which games were repeated.

## Scoped repair

Keep immutable counts-only rejection receipts for a bounded actual PDF response that failed existing quarter reconciliation. Bind the exact retained native digest, source digest, event ID, start clock, source URL and actual observation time. Verify immutable receipt digests and the retained native identity; hold the same event/clock/URL for 24 hours, deduplicate native versions, and prioritize remaining eligible targets in existing newest-first order. Retain at most the existing 12 requests/8 successful games per run. HTTP401/403/429 still stop the batch, no failed HTTP response constitutes a verified PDF rejection. No new provider access, paid requests, schedule, raw PDF publication, acceptance gate or outcome/qualification change. Attempt records are not facts and are not consumed as player statistics.

## Verification and acceptance

Five focused local tests passed against the actual quarter parser and a scratch harness reusing the exact immutable save semantics. Three new assertions failed before the patch; tests cover advancing past held targets, expiry/invalid receipts, duplicate source selection, denial stop, accepted fixture/readback and reuse. These are synthetic regressions, not recovered production games. Existing hosted checks and subsequent ordinary collector readback must establish actual heldTargets/duplicateTargets/attemptReceipts and accepted independently reconciled games; the source-placeholder and rebound-mismatch reasons remain unresolved. No roadmap completion or model promotion claimed.
