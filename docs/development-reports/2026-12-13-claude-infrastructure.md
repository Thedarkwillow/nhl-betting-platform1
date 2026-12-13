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
