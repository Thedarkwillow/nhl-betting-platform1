# 2026-12-13 claude-infrastructure run log

## Run 1 — 15:45Z (07:45 PT, between protected windows; read-only verification + this report)

### Verified
- **6 AM Pacific Odds API scheduled capture (PR #1125 even sport rotation)** — run
  [49119226994](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49119226994):
  `scheduledCaptureVerified=true`, 18 requests, 280 credits used of the 280 paced slot cap, 2,000 reserve kept,
  `rawRowsPublished=0`. Today's events captured in rotation NFL → NHL → NBA:
  NFL 3 events, NHL 2 events, NBA 2 events, each with `archiveReadbackVerified=true` (readbacks 14:06:20Z–14:06:32Z).
  Discovered: NBA 6, NHL 4, NFL 17; esports 0 listed. NHL/NFL capture with readback is therefore **verified**
  for the owner's 2026-12-12 decision. Follow-up runs 49121315176 and 49123402914 correctly returned
  `scheduled_slot_already_claimed` with 0 credits.
- Direct PrizePicks partner receipts, native Underdog roster research, Late morning board recovery: all `success`.
- Finals ingestion watchdog: every run since 14:14Z `success`.
- Elite Strikers Discord production alerts: success (latest scheduled 49124854391).
- Failed runs in the last 24h: none. Cancellations (49121431629, 49123508532, 49121537295) are
  concurrency supersessions of workflow_run chains; superseding runs succeeded.

### Still pending (time-gated)
- (a) Neon staging writer check — rerun after 11:00 PT; apply batches only after it passes.
- (b) First Sunday 09:15 PT (17:15Z) NFL context-holds dispatch — verify dispatch, active-run guard and archive readback after 10:40 PT.
- Daily operational briefing — due on the first run between 10:40 and 13:40 PT.

Roadmap status unchanged by this run (evidence-only).

## Run 2 — 18:45Z (10:45 PT, after the protected window)

### Verified
- **9 AM Odds API capture** run 49138195601: 34 requests, 280 credits, 8 events captured in NFL → NHL → NBA rotation,
  all with archive readback (17:06:25Z–17:06:37Z); 12,782 credits remaining, reserve 2,000; follow-ups claimed with 0 credits.
- **(b) Sunday 09:15 PT NFL context-holds dispatch**: run 49139261620 started 17:15:33Z, `owner_window_exception=nfl_sunday_0915`,
  `holds_frozen` pg-0916, reforecast readback 17:22:02Z; single dispatch in the slot. NFL inactives snapshot was empty,
  so 800 NFL rows were held; handoff `ci-2026-12-13-nfl-inactives-empty` to claude-models.
- **Neon** staging read-only: 626 Valorant documents (last ingest 2026-12-12T23:28Z), 1 public report snapshot.
- **Discord**: latest production run 49148833935 sent 8, failed 0; 0 qualified recommendations.
- Daily operational briefing: `docs/development-reports/2026-12-13-operational-briefing.md`.

### Pending
- (a) Neon staging writer check rerun after 11:00 PT (yesterday's 49038171006 already passed); then apply batches for
  Valorant indexes 1–100 when finals land; props-writer wiring still open.
- Open PR #1133 belongs to the manual Goblin-watchlist thread; not touched by the scheduled run.
- Handoff ci-2026-12-13-nhl-prospective-grading-timeout: timeout raised 18 → 30 min in #1136; close after two scheduled successes.

## Run 3 — 19:45Z (11:45 PT, after 11:00 PT)

### Verified
- **(a) Neon staging writer check** run [49155256047](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49155256047):
  `success`, writes 0. Both writers (`esports`, `props`): `userMatches=true`, `connected=true`, `currentUserMatches=true`,
  host pinned/Ohio, `restricted=true`, `mutateTables=0`, `otherSchemaUsage=0`; esports 1 insert table, props 6 insert tables.
  The `tls=false` field reads `pg_stat_ssl` on the backend; the client connects with `sslmode=verify-full`, and Neon's proxy
  terminates TLS before the backend, so it is expected (same value in the passing 49038171006). Open item (a) closed.
- **Valorant apply batches** (ESPORTS-NEON-STEP4): dry run 1–100 (49155379504) again 100 `not_final`, 0 eligible,
  exits 1 by design (no write). Dry run from 727 (49155649387) found 4 new eligible documents (7 maps, 70 player-maps);
  apply run [49155860784](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49155860784):
  `staging_ingested`, 4 validated, 4 inserted, 0 identical, 0 paid requests.
  Neon readback (`br-royal-band-beb3c6j5`): `esports_archive.valorant_match_documents` = 630, last ingest 2026-12-13T19:53:28Z.
  `props.*` and `esports.*` tables still 0 rows (props-writer wiring open).
- NHL prospective grading after the 30-minute timeout (#1136): push run 49149216615 `success` (~17 min). Waiting for
  two scheduled successes (02:10Z and 08:20Z) before closing the handoff.
- Finals ingestion watchdog and Elite Strikers Discord production alerts: all runs since 18:45Z `success`
  (latest Discord 49153458100). No failed runs on main since run 2 apart from the expected not_final dry run above.

### Pending
- Valorant indexes 1–100: re-dry-run once those matches are final; next new documents start at index 731.
- Props-writer wiring into the capture path (Neon `props.*` still empty).
- NHL grading timeout handoff: two scheduled successes.

Roadmap status unchanged by this run (evidence-only).

## Run 4 — 22:45Z (14:45 PT)

### Verified
- No failed runs on main since run 3. Finals ingestion watchdog cancellation 49168079873 was a concurrency supersession;
  later watchdog runs (through 49172541903) `success`. Elite Strikers Discord production alerts all `success` (latest 49173453185).
- Daily operational briefing already published for today (no second briefing).

### Repaired / in progress
- **Props-writer wiring** (handoff `cm-2026-12-12-props-writer-wiring`, ESPORTS-NEON-STEP4): PR adds
  (1) a CI proof of `apps/esports-neon/checks/props_writer_local.py` on a second disposable `postgres:17` service, using a
  synthetic batch built by the real `buildBatch` (`apps/esports-neon/checks/props_batch_fixture.cjs`); locally on PG16:
  `props_writer_local_ok` (first insert 1/3/15/2/1/1, identical rerun 0, conflict quarantined `prediction_mismatch`, 3/3 update/delete refused);
  (2) `.github/workflows/neon-props-staging-intake.yml`: after `Paper grade performance summary` (and manual dispatch), builds
  `/tmp/props_batch.json` from archived evidence and inserts into pinned staging as the insert-only props login. Applies only when
  `vars.PROPS_NEON_STAGING_WRITE_ENABLED=1`; otherwise logs `props_write_skipped` with counts. Skips protected windows.
  Secret name `PROPS_NEON_STAGING_WRITER_DATABASE_URL` and host pin `ESPORTS_NEON_STAGING_HOST` confirmed as used by the passing writer check 49155256047.
  The repo variables API is not reachable from this session, so whether the PROPS flag exists is checked by the first dispatch.

### Handoff
- `ci-2026-12-13-tier-challenger-timeouts` → claude-models: tier-challenger research report step hit the 170-min timeout twice on 12-12;
  today's run 49157868566 still in that step. Claimed files untouched.

Roadmap status unchanged by this run.
- **Follow-up 22:58Z**: PR #1153 merged (squash 02d77f31) after `build` (CI log `props_writer_local_ok`), `regression` and `audit` passed.
  Dry-run dispatch [49175363328](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49175363328) (`apply=false`): `success`,
  `props_batch_built` with 11 snapshot documents, 88,093 offers, 439,841 predictions, 31,355 grades and 485 qualification slices from 56 settlement documents.
  Skipped rows: 8,571 `secondary_odds_api_row`, 594 `probability_out_of_range` and 34 `slice_outside_schema`. Result `props_write_skipped`, 0 Neon writes.
  Next: the next `Paper grade performance summary` run (cron 04:20Z) chains into this intake. It writes to staging only if
  `vars.PROPS_NEON_STAGING_WRITE_ENABLED=1`. Verify the `props_written_staging` counts and the Neon `props.*` readback, and check that the
  ~440k-prediction first insert fits the 15-minute timeout.
