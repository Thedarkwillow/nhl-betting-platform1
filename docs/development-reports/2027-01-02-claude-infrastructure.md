# 2027-01-02 claude-infrastructure

## Scheduled run 01:45 PT / 09:45Z

- No open claude-infra PRs and no failed or timed-out workflow runs since 2027-01-01 19:30Z. Non-success runs were superseded cancellations (Early-line forecasts, paper grade summary).
- Props intakes since 02:00Z succeeded or were skipped as designed (latest success 53274319161, 08:48Z).
- Neon staging read-only SQL 09:46Z: **867,491,840 bytes** (+32 MB since 18:50Z Jan 1), about 206 MB below the 1 GiB free-plan branch limit. props.snapshot_documents 59 (latest ingested 2027-01-01 21:48Z).
- Storage decision still open: no owner choice recorded (pause the props copy, keep 14 days, or leave it). R001 stays unapplied. At the recent rate the branch reaches 1 GiB in roughly 5–7 days.
- Lane file left as the project thread's checkpoint (active NEON-TRANSFER-QUOTA claim).

## Scheduled run 03:45 PT / 11:45Z

- No open claude-infra PRs; no failed or timed-out workflow runs since 09:30Z (non-success runs were superseded cancellations of Early-line forecasts and paper grade summary). Latest props intake success 53289915991 (11:18Z).
- Neon staging read-only SQL 11:45Z: **868,605,952 bytes** (+1.1 MB since 09:46Z). props.snapshot_documents 59, latest ingested 2027-01-01 21:48Z (no new captures expected before the 6 AM PT window).
- Storage decision still open (pause props copy, keep 14 days, or leave it). R001 stays unapplied.
