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
