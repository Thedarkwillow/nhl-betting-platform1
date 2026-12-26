# 2026-12-26 claude-infrastructure

## Neon transfer quota: cause and fix (owner request: trim)

- **Limit exceeded: outbound transfer.** Project `cool-violet-62265442` has sent 5.60 GB this month against the Free plan's
  5 GB; 5,603,192,127 of 5,603,195,707 bytes came from the staging branch. Compute is suspended until 2027-01-01 00:00 UTC.
- Other limits are fine: staging is 580 MB (Free limit 1 GB per project), compute 29,806 CU-seconds (8.3 CU-hours).
  There are no snapshots and only two branches, so there is nothing idle to drop.
- **Cause (inferred from measured bytes; Neon gives no per-query breakdown).** The props intake replays the full history after
  every successful grade summary and loaded its scratch tables with one INSERT per row. PostgreSQL answers each INSERT.
  The Dec 26 batch has about 1.9 million rows, so roughly 49 MB per run before TLS, over about 95 successful runs.
- **Fix.** `ingest_props_batch.py` loads the scratch tables with COPY, which gets one answer per table. Validation, conflict
  checks, quarantine and insert-only rules are unchanged.

| Local PostgreSQL, 50,000-row batch | Bytes sent by the server | Per row |
|---|---|---|
| Before, replay | 1,302,523 | 26.05 |
| After, replay | 2,674 | 0.05 |

- Stored rows were identical between writers, and each writer replayed the other's rows with 0 inserts and 0 quarantined.
  Floats keep the 15-digit rounding of the old float8-to-numeric cast; `checks/props_writer_local.py` now checks that in CI.
- **Not verified on Neon yet.** It refuses connections until the reset, so intake runs keep failing until then. No data is
  lost: each run rebuilds the batch from the R2 archive.
- **After the reset:** check the first intake and `data_transfer_bytes`, then run the owner-approved R001 (dry run first).
