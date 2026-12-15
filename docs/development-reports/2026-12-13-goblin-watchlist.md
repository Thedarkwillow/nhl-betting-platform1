# 2026-12-13 — Elite Strikers Goblin watchlist repair (RP-DISCORD-EXTERNAL-127-GOBLIN-WATCHLIST)

Lane: Claude Infrastructure (subclaim of RP-DISCORD-EXTERNAL-127-PRODUCTION). Roadmap status unchanged until a real automatic watchlist delivery receipt is recorded.

## Finding
Run 49129688639 (dispatch, 2026-12-13 15:45Z): all 7 destinations verified, `production_no_eligible_events`, candidates 0, sent 0. The watchlist (#1092) only emitted Goblins that were new or changed in a same-day PrizePicks movement comparison, observed within 15 minutes, capped at one per run. The public report at that time had `movement: []` (only the 06 slot capture existed), so nothing could qualify, although the report held 1,366 roster-matched PrizePicks Goblin rows (NFL 1,296, NHL 70).

## Change
See docs/ELITE_STRIKERS_DISCORD_OUTBOUND.md, "Goblin research watchlist". Qualification gates, frozen models and recommendation routing are unchanged.

## Evidence
- Unit tests: test/discord-bot-destinations.test.cjs (watchlist filters, batching, dedup, separate caps, replay).
- Archive replay and post-merge automatic delivery: recorded below once available.

## Delivery after #1132
- Push run 49132893931 (16:15Z) plus 12 owner-requested dispatches 16:34–16:45Z: all 52 per-game batches confirmed (4 per run), 0 failed, 0 unconfirmed; each run's alreadyClaimed rose by the previous sends (dedup verified across runs).

## Ranked shortlist (owner feedback 16:44Z)
Owner found the full-board batches too cluttered. The watchlist now ranks by the existing uncalibrated research score, keeps one threshold per player and market and posts the top 5 per game with L5/L10/L20, average, head-to-head, workload and injury status. Preview on the 2026-12-13 report: 1,312 verified Goblins → 651 alternate thresholds collapsed → 90 picks in 18 game messages (max 1,739 chars).

## Ranked watchlist and daily record (#1134, merged 2026-12-13 17:30Z)
- One-time owner-approved window exception (decision card 16:49Z): dispatch runs 49140830388, 49140969731, 49141098999 (17:30–17:34Z) delivered all 10 ranked 10 AM game messages (4+4+2, alreadyClaimed 0→4→8), 0 failed/unconfirmed, `watchlistManifest: recorded` each run.
- Automatic runs after the window: 49148833935 (Cloudflare backup dispatch, 18:45Z) sent 4 watchlist + 4 other-channel messages (separate caps); 49150088495 (workflow_run, 18:57Z) sent the last 4 watchlist messages; 49153458100 (workflow_run, 19:28Z) sent 0 watchlist (all 8 alreadyClaimed) and 4 other-channel messages. 0 failed/unconfirmed throughout.
- 9 AM capture selection: 1,327 verified Goblins → 660 alternate thresholds collapsed → 90 picks in 18 game messages.
- NBA: owner chose a PrizePicks partner NBA pull per 6/9 AM slot (decision card 16:33Z); Infrastructure merged #1133 at 18:50Z; first live NBA capture 2026-12-14 06:00 PT. Pending verification that NBA Goblins reach the watchlist.
- Daily record (goblin-watchlist-record.yml): pending first graded post for 2026-12-13.
- Standard watchlist (owner request 2026-12-13 PM): Standard tier added with its own channel variable, caps, ids and daily record. Preview on the 17:20Z report: 990 verified Standard offers → 18 game messages, 90 picks, longest 1,893 characters. Inactive until ELITE_STRIKERS_STANDARD_WATCHLIST_CHANNEL_ID is set.
- Dec 14 check: the first NBA partner captures (06:00 and 09:00 PT, #1133) were evaluated and identity-verified (NBA Goblin rows: 1,763 scored). Watchlist runs from 17:30Z show `snapshots: 3` (NBA, NFL, NHL), 1,936 offers, 18 game batches; automatic runs 49365270814, 49374120412, 49380651580, 49387539557 sent them with 0 failed/unconfirmed.
- Dec 13 daily record did not post: GitHub fired the hourly record cron once (49232988693, 07:10Z, not ready: 63 hit / 17 miss / 10 final_missing), and a next-day build read archived captures with a next-day clock, which the capture reader rejects (all 90 identity_unresolved in preview 49434580449). Fix: read captures as of the end of the capture's Pacific date, and also run the record after each board update (workflow_run).
