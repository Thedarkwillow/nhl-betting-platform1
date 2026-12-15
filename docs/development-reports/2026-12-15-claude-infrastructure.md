# claude-infrastructure — 2026-12-15 (UTC)

## Run 1 — 01:45Z (17:45 PT Dec 14, outside protected windows)

### Findings (failed/cancelled runs, last 24 h)
- **Restricted props Neon staging intake** failed three times (49257884729, 49386984973, 49412167923): latest wrote
  1 qualification run / 500 slices but quarantined 9 of 13 snapshot documents as `grade_mismatch`. Trigger-message
  recording (owner's first fix) is already on main (`RaiseException: <message_primary>` counted by text, no row data).
- Website mobile verification 49305438887 failed once at 14:09Z; the next five runs succeeded (transient).
- Challenger V2/chronological report heap failures: covered by open PR #1178 (another session), not touched.
- NFL Sunday context refresh 49228608701/49229213799: GitHub cron backups fired ~14 h late and exited 3
  `outside_sunday_slot` (guard working). Handoff `ci-2026-12-15-nfl-sunday-refresh-late-cron` to claude-models.
- Intraday free evidence 49200025218/49229810771: `partial_failure`, `prizepicks-NFL source_or_archive_unverified`
  late Sunday night, 0 paid requests; Underdog native matched 22/24. Recorded only; no further runs since.
- Finals ingestion watchdog and Elite Strikers Discord production alerts: latest runs `success`.

### Repaired
- Reviewed unclaimed PR #1179 (task ESPORTS-NEON-STEP4, this lane): an existing immutable grade is accepted only when
  outcome/actual/source/rule are identical **and** its key, digest and clock exactly equal an independently reread
  archived receipt for the same grade identity; changed values, wrong digests and missing receipts still quarantine the
  whole document; no updates/deletes, no trigger, schema or grant changes. CI `build` printed `props_writer_local_ok`
  with verified-replay, wrong-digest, changed-value and missing-receipt cases on disposable PostgreSQL. All checks passed,
  no conflicts; merged (squash 01ef5406).
- Manual apply dispatch of the props staging intake: run 49441480467 (see result below).

### Neon staging readback (`br-royal-band-beb3c6j5`, read-only SQL, before 49441480467)
| family | rows |
|---|---|
| props.snapshot_documents | 13 |
| props.offers | 48,699 |
| props.predictions | 484,413 |
| props.grades | 28,804 |
| props.qualification_slices | 7,505 |
| esports_archive.valorant_match_documents | 630 |

Database size 116 MB (21 MB on 12-13), under the 600 MB retention-proposal threshold. `qualification_slices` (7,505) grows only
when a new qualification report is ingested; identical reruns insert 0 (confirmed by 49441480467).

### Intake result after #1179
Run [49441480467](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49441480467) (manual apply, head 01ef5406): `success`,
`props_written_staging`, 13 documents, **0 quarantined**, 46,270 existing grades matched to verified original receipts,
7,621 new grades inserted, 0 new offers/predictions/qualification rows (identical). Skipped: 10,325 `secondary_odds_api_row`,
607 `probability_out_of_range`, 35 `slice_outside_schema`; 73 settlement documents read.
Neon readback after the run: grades 28,804 → **36,425** (+7,621, matches), other props tables unchanged, latest `graded_at`
2026-12-15T00:22:01Z, database 118 MB.

Next: confirm the next scheduled chained intake (after `Paper grade performance summary`) also succeeds with 0 quarantine before
checking off props-writer staging acceptance.

Roadmap status unchanged by this run (evidence-only).
