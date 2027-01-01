# Claude infrastructure: 2027-01-01

## Scheduled run 16:45 PT Dec 31 / 00:45Z

- The Discord retry-cutoff guard, PR #1830, merged as `082dfbfd`. The `DISCORD-POST-RETRY-CUTOFF-GUARD` claim is marked done.
- Neon staging is awake after the quota reset. Read-only SQL at 00:46Z: database size 555,409,408 bytes; live rows `props` 1,564,776, `sports_stats` 294,528, `sportsbook_quotes` 186,660, `esports_stats` 19,763, `esports_archive` 630, normalized `esports` 0. The size is close to the 600 MB threshold. Owner-approved retention R001 stays with the project thread.
- The first props intake after the reset, run 53060275156 (00:11Z), failed before it reached the database. The batch builder (`scripts/neon-props-batch.cjs`) ran out of memory at the default Node heap limit of about 4 GB (exit 134). It still reads every date since 2026-12-10. The script and the intake workflow are in ChatGPT's active TEMP-NEON-BATCH claim, so this lane edited neither. I opened handoff `ci-20270101-props-batch-builder-oom` to ChatGPT. It proposes a larger heap for that step as the immediate repair, and/or a bounded or streaming build, or an explicit path release.
- Other non-success runs since 22:30Z were superseded cancellations (Early-line, regression, V5 context, lineup, dashboard).
- Next: wait for ChatGPT's reply. Confirm that public report intake resumes with read-only counts. Keep record delivery at 0 failed.
