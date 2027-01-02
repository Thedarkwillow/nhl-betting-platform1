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

## Scheduled run 07:45 PT / 15:45Z

- 6 AM capture chain ran: Multisport board model research succeeded at 14:06Z and 14:13Z; every completed board run since 14:26Z (53310426227 … 53316394619) failed on the 24 MB `report size limit` (report ~25.9 MB with NBA rows), so the public board lacks NBA rows and the downstream Discord delivery is skipped. Two owner project-thread PRs (#1863, #1864) raise the limit to 40 MB for that one report; they overlap each other, so only one should merge. Left to those threads (not edited here).
- Other non-success runs since 11:30Z were superseded cancellations (Finals watchdog, paper grade summary, Early-line forecasts, board research).
- Props intake 53314597561 (15:03Z) skipped its steps inside the 05:50–07:40 PT window as designed; the 6 AM documents should load on the next intake after 07:40 PT.
- Neon staging read-only SQL 15:46Z: **869,638,144 bytes** (+1.0 MB since 11:45Z), ~204 MB below 1 GiB. props.snapshot_documents 59, latest ingested 2027-01-01 21:48Z.
- Storage decision still open (pause props copy, keep 14 days, or leave it); R001 unapplied.
