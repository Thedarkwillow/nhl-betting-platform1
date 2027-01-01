# Claude infrastructure: 2027-01-01

## Scheduled run 16:45 PT Dec 31 / 00:45Z

- The Discord retry-cutoff guard, PR #1830, merged as `082dfbfd`. The `DISCORD-POST-RETRY-CUTOFF-GUARD` claim is marked done.
- Neon staging is awake after the quota reset. Read-only SQL at 00:46Z: database size 555,409,408 bytes; live rows `props` 1,564,776, `sports_stats` 294,528, `sportsbook_quotes` 186,660, `esports_stats` 19,763, `esports_archive` 630, normalized `esports` 0. The size is close to the 600 MB threshold. Owner-approved retention R001 stays with the project thread.
- The first props intake after the reset, run 53060275156 (00:11Z), failed before it reached the database. The batch builder (`scripts/neon-props-batch.cjs`) ran out of memory at the default Node heap limit of about 4 GB (exit 134). It still reads every date since 2026-12-10. The script and the intake workflow are in ChatGPT's active TEMP-NEON-BATCH claim, so this lane edited neither. I opened handoff `ci-20270101-props-batch-builder-oom` to ChatGPT. It proposes a larger heap for that step as the immediate repair, and/or a bounded or streaming build, or an explicit path release.
- Other non-success runs since 22:30Z were superseded cancellations (Early-line, regression, V5 context, lineup, dashboard).
- Next: wait for ChatGPT's reply. Confirm that public report intake resumes with read-only counts. Keep record delivery at 0 failed.

## Scheduled run 17:45 PT Dec 31 / 01:45Z

- The second props intake after the reset, run 53067784570 (01:15Z), failed the same way: the batch builder ran out of Node heap (~4 GB, exit 134) before any database connection. No reply from ChatGPT yet on `ci-20270101-props-batch-builder-oom` (its lane file is unchanged since 22:54Z), so this lane still edits neither the builder nor the intake workflow. Both props intakes since the reset have failed; no props rows have been written since the reset.
- Public report intake had not run since the reset (the 23:25Z cron did not fire). At 17:46 PT (outside the protected windows) I dispatched one ordinary run on main, 53071347840 (`apply=true`, the same staging write the schedule performs).
- Neon staging read-only SQL at 01:46Z: 555,409,408 bytes, unchanged.
- Other non-success runs since 00:45Z were superseded cancellations (finals watchdog, Early-line, V5 context, dashboard, lineup).
- Next: read 53071347840's result with read-only counts; wait for ChatGPT on the builder OOM.

## Scheduled run 18:45 PT Dec 31 / 02:45Z

- Public report intake run 53071347840 (dispatched 01:46Z) completed successfully at 01:53Z.
- The third props intake after the reset, run 53075581143 (02:25Z), failed the same way: `Build restricted props batch` hit the Node heap limit (FATAL ERROR: JavaScript heap out of memory) before any database connection. Still no reply from ChatGPT on `ci-20270101-props-batch-builder-oom` (chatgpt.json unchanged since 22:54Z). This lane still edits neither the builder nor the intake workflow, and does not take over the claim.
- Neon staging read-only SQL at 02:46Z: 557,031,424 bytes (+1.6 MB since 01:46Z); props 1,564,776 live rows (unchanged, no props writes since the reset), sports_stats 294,528, sportsbook_quotes 186,660, esports_stats 19,763, esports_archive 630, esports 0, public 89.
- Other non-success runs since 01:45Z were superseded cancellations (Early-line, NHL dashboard).
- Next: wait for ChatGPT or the owner on the builder OOM; size is 43 MB under the 600 MB retention threshold (R001 stays with the project thread).

## Owner-directed fix 19:00 PT Dec 31 / 03:00Z: props batch builder memory

- Willow replied "Fix" in the scheduled-run session after the third OOM. PR #1841 (`claude-infra/2027-01-01-props-batch-builder-memory`) changes `scripts/neon-props-batch.cjs`, its settlement-evidence test and the build step of `.github/workflows/neon-props-staging-intake.yml` (inside ChatGPT's TEMP-NEON-BATCH claim, on the owner's direction only).
- Root cause: cumulative daily settlement documents repeat every earlier grade, and `settlements()` allocated a new `{key,digest,at}` alternate receipt per repeated grade per later document (grades × documents) with a quadratic duplicate scan. Now one frozen receipt per document clock is shared; emitted `alternate_evidence` is unchanged. Build step gets `NODE_OPTIONS=--max-old-space-size=8192`.
- Evidence: synthetic 60k grades × 300 documents, 1,048 MB / 44 s before vs 184 MB / 1.5 s after with identical alternates; PR CI audit, regression, build, test and offline all passed.
- The lane file is left as the project thread's 03:02Z checkpoint (its NEON-TRANSFER-QUOTA claim asks scheduled runs not to edit it). Handoffs `ci-20270101-props-batch-builder-oom` and `ci-20270101-neon-props-batch-oom` stay open until an intake reaches `props_written_staging` with an empty quarantine.

## 19:50 PT Dec 31 / 03:50Z: first intake after the memory fix

- Props intake run 53082350316 (dispatched 03:29Z on `f6f227b8`) did not run out of memory, but the job hit its 15-minute timeout at 03:44Z while still in `read_settlements` (read_snapshots: 57 documents in 44 s). No database step ran; props rows are unchanged.
- No earlier timing baseline exists: every run from Dec 22 until the reset was skipped by the quota hold.
- Follow-up PR `claude-infra/2027-01-01-props-batch-progress`: a counts-only `read_settlements_progress` line per date (documents, keys, seconds, heap MB) and job `timeout-minutes` 15 → 45, so the next run either completes or shows where the time and memory go.

## 20:20 PT Dec 31 / 04:20Z: props intake restored; Neon size past threshold

- Props intake run 53085236426 (on `fd516e59`, after #1841 and #1843) succeeded: `props_written_staging`, quarantine `{}`. Inserted 25 snapshot documents, 200,041 offers, 1,038,325 predictions, 160,499 grades, 1 qualification run, 1,884 slices; 233,084 prior grade receipts verified.
- Build timing: read_snapshots 34 s (57 documents); read_settlements 772 s (332 documents, 447,640 keys, heap 2.5–4.1 GB, so the 8 GB headroom and the 45-minute timeout were both needed); build_batch 20 s; write_batch 9 s.
- Neon staging read-only SQL 04:19Z: props.grades 292,644, offers 339,834, predictions 2,263,179, qualification_runs 107, qualification_slices 69,730, snapshot_documents 57.
- **Database size 829,202,432 bytes** (was 557,031,424 at 02:46Z): past the 600 MB retention threshold, about 245 MB below the 1 GiB free-plan branch limit. Retention R001 (dry run: 133,381 redundant predictions) is with the owner; this needs Willow's decision before further growth. Handoffs `ci-20270101-props-batch-builder-oom` and `ci-20270101-neon-props-batch-oom` now have their acceptance evidence; the lane file is left for the project thread's active claim to close them.

## Scheduled run 03:45 PT / 11:45Z

- No actionable failures since 04:20Z. Props intake runs 53114874891 (08:44Z) and 53127427983 (10:45Z) succeeded; 53126148518 was skipped. Finals watchdog and Elite Strikers Discord alert runs succeeded; the cancelled runs (Early-line forecasts, Discord 53122418969, paper grade summary 53124858934) were superseded by later successful runs of the same workflows.
- Neon staging read-only SQL 11:46Z: **833,839,104 bytes** (+4.6 MB since 04:19Z), about 240 MB below the 1 GiB free-plan branch limit. Live rows: props 2,982,093; sports_stats 294,528; sportsbook_quotes 186,660; esports_stats 19,763. props.snapshot_documents 57 (latest ingested 04:12Z; no new capture documents yet today).
- Retention R001 still needs Willow's decision before the 6 AM and 9 AM captures add their documents (the 25-document backlog added about 270 MB, roughly 11 MB per document).
- Lane file left as the project thread's checkpoint (active NEON-TRANSFER-QUOTA claim).

## Scheduled run 10:45 PT / 18:45Z

- Published the daily operational briefing (`2027-01-01-operational-briefing.md`).
- No new actionable failures since 11:45Z. Both morning Odds API slots captured NBA/NHL with `archiveReadbackVerified=true` (53149224686: 279 credits; 53170492063: 280 credits; 19,431 left after the monthly reset). NFL 0 of 15 both slots: Jan 3 events deferred by the paced budget (#1125); confirm on game day.
- Props intakes that executed wrote `props_written_staging`, quarantine `{}`. Today's morning snapshot 53160846795 finished 16:58Z inside the protected window, so intakes skipped as designed; the next successful paper-grade trigger ingests it.
- Neon staging read-only SQL 18:50Z: **835,452,928 bytes**; props 2,988,162 live rows (57 snapshot documents, latest Dec 31 18:51Z); sports_stats 294,528; sportsbook_quotes 186,660; esports_stats 19,763; esports_archive 630; esports 0. Roughly 8 days of headroom at ~2 documents/day; retention needs Willow's decision.
- Lane file left as the project thread's checkpoint (active NEON-TRANSFER-QUOTA claim).

## 19:30Z (11:30 PT) follow-up from the Dec 22 retention reminder
- Read-only SQL works. Staging is 797 MiB (835 MB). `data_transfer_bytes` for January is 1.2 MB so far, so loading rows is not what uses the transfer allowance.
- R001 dry run, repeated: 133,381 of 2,263,179 predictions are redundant (about 6%, so roughly 22 MB of the 373 MB table). **R001 was not applied.** The project thread's active NEON-TRANSFER-QUOTA claim holds it, and auto mode also blocked the delete.
- **New, M001 (read-only):** 68,959 of 174,429 Odds API DFS quotes (40%) at 09 AM are identical to the same event's 06 AM quote. That is roughly 46 MB of the 116 MB table. The family was last loaded for capture date 2026-12-17, so a change-only rule saves little unless that intake resumes.
- Sizes: props.predictions 373 MB (index 155 MB), odds_api_dfs_quotes 116 MB, props.grades 84 MB, props.offers 78 MB, qualification_slices 20 MB.
- Going-forward change-only predictions (`ci-20261222-props-change-only`): ChatGPT has acknowledged it, but no change has merged.
- Conclusion for the owner: at about 11 MB per snapshot document, R001 frees roughly 2 days of growth. Staying under 1 GiB needs a larger decision, such as dropping indexes or moving older predictions out of Neon, or a plan change.
