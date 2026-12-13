# 2026-12-12 — claude-infrastructure run (manual, 22:15Z / 14:15 PT)

Outside protected windows. No other claude-infrastructure session active (no open lane PR, no non-main lane runs since 19:15Z). The daily briefing is not due: this run started after 13:40 PT.

## Verified production evidence (read-only)

| Area | Evidence | Result |
|---|---|---|
| 6 AM capture | Odds API 48983361187, direct PrizePicks 48983361171, Underdog 48983361245 | `scheduledCaptureVerified: true`, `external_in_hour_dispatch`, archive readback verified, 0 raw rows published |
| 9 AM capture | Odds API 49001557830, direct PrizePicks 49001557583, Underdog 49001557757 | Same; NBA 6/8 events captured (5,714 PP / 1,291 UD rows); morning movement comparable events 6 |
| Odds API quota | Both slots | 280 credits each (cap 280), reserve 2,000, remaining 13,378. NHL 0/17 and NFL 0/15 events captured (`complete_event_exceeds_budget` / `quota_or_provider_stop`) |
| Cloudflare backup | Deploy run 49012673461 | Worker `nhl-board-dispatcher` version db3e8ef5 deployed 18:53Z with #1116; dispatches seen every cron tick since 19:06Z |
| Finals watchdog | 49026033382 | All lanes `slot_already_served` / `grading_already_followed`. The 13 cancellations were pending-queue replacements (`cancel-in-progress: false`), not failures |
| Discord | Elite Strikers 49030792567 | `production_delivered`, sent 4, alreadyClaimed 24, failed 0, 7/7 destinations verified, paidRequests 0. Named observations only; 0 recommendations |
| Website | Mobile verification | Last failure 14:09Z; green from 14:29Z on |
| Neon | Project cool-violet-62265442, staging branch br-royal-band-beb3c6j5 | Schema present; all six `pn_*` roles have no password; valorant docs 0, props offers 0, qualification_slices 90, report snapshots 1 |

## Failures in last 24h (133 failed/cancelled)
- Morning capture `schedule` failures at 08:30–08:56Z (00:30 PT) came from an old cron trigger. Current workflows have no `schedule` trigger, and Worker dispatches at 6/9 AM succeeded.
- Restricted Valorant Neon intake: apply requested while writes are disabled, so it fails closed by design. Owner blocker.
- Partner esports offer collection (18:52Z): claude-esports lane, not touched.
- Full regression suite failures at 18:45–18:52Z: green on main since 18:57Z.

## Change in this PR
- `scripts/publish-pickfinder-derived.cjs`: the shared publisher's commit identity is now "Prop Nexus public research reporting" / "Publish validated public research website report". It was labelled "PickFinder" but publishes our own derived research; ~390 commits/day carried a retired-source label. 9/9 publisher tests pass. Logic is unchanged.

## Roadmap status
Unchanged. Nothing newly meets acceptance criteria.

## Blockers needing owner
1. Neon: set passwords for `pn_esports_archive_ingest` and `pn_props_ingest` in the Neon Console, then paste them straight into GitHub Actions secrets (never into chat or the repo).
2. Odds API: the 280-credit per-slot cap covers NBA only. NHL/NFL scheduled captures need an owner budget decision within existing credits.

## Next run
- Verify the first Sunday 09:15 PT NFL context-holds dispatch (2026-12-13 17:15Z): one dispatch, guard, readback.
- Acknowledge inbound chatgpt-lane handoffs individually.

## Follow-up (22:4xZ): owner decisions
- **Odds API split:** the owner chose an even share. Scheduled captures now rotate today's events across sports instead of NBA first (`scheduledOrder` in `scripts/odds-dfs-board-recovery.cjs`, new test). The cap (≤280/slot, paced to month end), the 2,000 reserve and total spend are unchanged. First live check: 2026-12-13 06:05 PT capture. Expect fewer NBA events and some NHL/NFL events with verified readback.
- **Neon writer secrets:** the owner reports the secrets are in GitHub. Read-only check run 49034674746 shows both `ESPORTS_NEON_STAGING_WRITER_DATABASE_URL` and `PROPS_NEON_STAGING_WRITER_DATABASE_URL` present and pinned to the Ohio host, but `userMatches: false`, `passwordInUrl: false` and `connection_failed` for both. The roles still have no password in Neon. The secrets need connection strings for `pn_esports_archive_ingest` / `pn_props_ingest` that include the password.
- **Infrastructure scheduled task** "Prop Nexus Infrastructure hourly" is disabled (paused 2026-12-12 22:06Z).

## Follow-up (23:35Z): Neon writers live, Valorant staging ingest
- Owner authorized setting the writer passwords this one time. Neon's role-reset API refused the SQL-created roles (HTTP 422), so passwords were set with `ALTER ROLE` on staging branch br-royal-band-beb3c6j5 only. The owner updated both GitHub secrets.
- Writer check [49038171006](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49038171006): both writers connected as the expected role. Esports: 1 insert table. Props: 6 insert tables. Both: 0 update/delete/truncate, no other-schema usage. Through the pooler, `tls: false` is the server-side view; the client connects with `sslmode=verify-full`.
- Valorant apply batches: 49038604745, 49038839635, 49039135213, 49039353178, 49039601381, 49039866413, 49040096838 covered indexes 101–726, with 626 inserted, 0 rejected, 0 duplicates and 0 paid requests. Neon readback: `esports_archive.valorant_match_documents` = 626. Batch 1–100 (49038292575) had 100 `not_final`, so nothing was written.
- Security note: the staging `neondb_owner` password appeared in tool output during setup. Rotating it is recommended.

## Follow-up (2026-12-13 02:45Z / 18:45 PT, scheduled run)
- No other claude-infrastructure session was active and no lane PR was open. The briefing is not due because the run started after 13:40 PT.
- Open item (a), the Neon writer check, was already resolved: run 49038171006 passed (see the 23:35Z section).
- Runs since 23:30Z: 0 failures. Elite Strikers 6/6 success, finals watchdog 8/8, pregame context holds 13/13. Two "Publish NHL Dashboard" runs were cancelled as concurrency replacements.
- `Private NHL prospective grading` run 49053843928 was cancelled by its 18-minute job timeout (the third such cancellation since 12-11). Grading belongs to claude-models, and the workflow uses the legacy private repo, so no edit was made. Handoff `ci-2026-12-13-nhl-prospective-grading-timeout` was opened.
- Roadmap unchanged.
- Next run: verify the Sunday 09:15 PT NFL context-holds dispatch on 2026-12-13 (17:15Z), and check that the 06:05 PT Odds API capture shows NHL/NFL events with readback after #1125.
