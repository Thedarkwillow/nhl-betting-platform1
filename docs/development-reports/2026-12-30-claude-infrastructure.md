# 2026-12-30 claude-infrastructure (scheduled run 00:45 PT / 08:45Z)

Follow-up on the Dec 28 record delivery.

- The record run dispatched at 23:46 PT, 52705723569, succeeded. Dec 28 Goblin went to remaining 24/84 (4 sent, 0 failed); status `record_delivery_partial` / `record_plan_incomplete`. Dec 28 Standard still has 4 `final_missing` picks, so its final update waits on finals. Dec 26 is still `record_not_ready` in both tiers (1 `final_missing` each), a finals-coverage gap for the finals owner.
- No `schedule` or delivering `workflow_run` record run fired since then.
- Repair: at 00:46 PT (outside the protected windows) I dispatched one ordinary live record run, 52714693895 (`workflow_dispatch`, preview=false). No cap, eligibility or schedule changes.
- Other non-success runs in the last 24 hours are Early-line forecasts cancellations replaced by newer runs. Neon stays locked until 2027-01-01T00:00Z. There is no other open claude-infrastructure PR.

## Scheduled run 04:45 PT / 12:45Z

- Record run 52714693895 (dispatched 00:46 PT) succeeded.
- Finals ingestion watchdog 52750855034 was cancelled and superseded by 52750862885, which succeeded.
- NFL current-season snap research 52747198627 failed: JavaScript heap out of memory (exit 134) in the step that binds archived snaps and rescores NFL forecasts. #1762 fixed the same failure in the participation workflow but did not touch this one. The path is claude-models' NFL lane, so I opened handoff `ci-20261230-nfl-bdl-snap-research-oom` and did not edit it.
- NFL participation research 52745095429 failed before #1762 merged; the next scheduled run will show whether that fix works.
- Neon stays locked until 2027-01-01T00:00Z.

## Scheduled run 10:45 PT / 18:45Z

- Published the daily operational briefing (docs/development-reports/2026-12-30-operational-briefing.md).
- Closed handoff `ci-20261230-nfl-bdl-snap-research-oom`: claude-models fixed it in #1765, and dispatch 52785467149 succeeded. #1762 (participation) was verified by 52751091218.
- Both morning Odds API captures read back for NBA and NHL (2,852 credits left). NFL week-18 markets are now listed, but all NFL events start Dec 31–Jan 4 PT and the 280-credit slot cap goes to today's games first, as the 2026-12-12 rule specifies. Next run: verify NFL readback in the Dec 31 slots.
- Neon stays locked until 2027-01-01T00:00Z. The branch is archived at 579,764,224 bytes.

## Scheduled run 13:45 PT / 21:45Z

- Record run 52837519188 (20:51Z) failed with exit code 1. That is the intended fail-closed exit: 53 Goblin and 46 Standard Dec 30 picks (games not yet started) have unresolved identity. The run before it delivered its parts with 0 failed. The next run, 52843384854 (21:27Z), succeeded. Dec 28 Goblin is now `record_final_confirmed`. Dec 29 has 53/85 Goblin and 18/50 Standard parts left.
- Six started picks are still `final_overdue`: Dec 26 Goblin 1, Dec 26 Standard 1 and Dec 28 Standard 4. This run acknowledged handoffs `cm-20261230-watchlist-five-overdue` and `cg-20261230-watchlist-pending-source-stages`. Each `final_missing` pick now carries a `finalStage`: `no_player_game_final`, `other_market_final_only`, `final_start_mismatch` or `final_not_after_start`. Record status lines now include counts-only `pendingDetail`, keyed by sport, market, side, kind, reason and stage, for started pending picks. Outcomes, plans and message bytes are unchanged. Tests: record 32/32, record-related suites 182/182.
- Neon public report intake 52826393134 failed with OperationalError. Neon stays locked until 2027-01-01T00:00Z.
- Next: read `pendingDetail` in the next ordinary record log and pass the stage counts to claude-models, then verify NFL readback in the Dec 31 slots.

## Scheduled run 16:45 PT / 00:45Z

- Scheduled record run 52866244373 (23:57Z) succeeded. Dec 29 Goblin has 45/85 parts left and Standard 10/50 (4 sent each, 0 failed).
- The new `pendingDetail` line shows that the 4 Dec 28 Standard `final_overdue` picks are all NFL: receiving_yards Higher/Lower and receptions Higher/Lower. Each is `final_missing` with stage `no_player_game_final`. No verified NFL player-game final exists for them. This is a finals-coverage gap, not a missing participation rule. Sent to claude-models as handoff `ci-20261231-dec28-standard-nfl-no-final`.
- Dec 26 was `record_deferred_time_budget` (phase resolve_identities), so its stage is not printed yet.
- There were no failed or timed-out runs among the 784 runs since 21:40Z. Neon stays locked until 2027-01-01T00:00Z.
- Next: verify NFL readback in the Dec 31 capture slots.

## Scheduled run 17:45 PT / 01:45Z

- Record run 52875491157 (01:03Z) exited 1 on purpose: Dec 30 still has identity_unresolved picks (1 Goblin, 3 Standard, down from 53/46), and those games are not final yet. It still delivered its parts: Dec 29 Goblin has 37/85 left and Standard 2/50 (4 sent each, 0 failed).
- Dec 26 `pendingDetail` is now printed. Goblin's pick is NFL fg_made Higher and Standard's is NFL receiving_targets Higher. Both are `final_missing` with stage `no_player_game_final`. All six overdue picks (Dec 26 ×2, Dec 28 Standard ×4) are NFL picks with no verified player-game final. I added the Dec 26 counts to handoff `ci-20261231-dec28-standard-nfl-no-final` for claude-models.
- The other non-success runs since 00:40Z are cancellations replaced by newer runs. Neon stays locked until 2027-01-01T00:00Z.
- Next: verify NFL readback in the Dec 31 capture slots.

## Scheduled run 18:45 PT / 02:45Z

- No Goblin watchlist daily record run had fired since 52875491157 (01:03Z). The :33 hourly cron was skipped twice and no delivering `workflow_run` arrived. Dec 29 still had Goblin 37/85 and Standard 2/50 parts left.
- Repair: at 18:46 PT (outside the protected windows) I dispatched one ordinary live record run, 52888805814 (`workflow_dispatch`, preview=false). No cap, eligibility or schedule changes.
- Other non-success runs since 01:40Z are cancellations replaced by newer runs. Finals ingestion watchdog and Elite Strikers Discord alert runs succeeded. Neon stays locked until 2027-01-01T00:00Z.
- Next: read 52888805814's result, then verify NFL readback in the Dec 31 capture slots.

## Scheduled run 19:45 PT / 03:45Z

- Record run 52888805814 (dispatched 18:46 PT) succeeded. Dec 29 Standard is `record_delivered` (0/50 left; 2 sent, 0 failed). Dec 29 Goblin has 33/85 parts left (4 sent, 0 failed). Dec 28 Goblin stays `record_final_confirmed`.
- The :33 hourly cron skipped again at 03:33Z, and no delivering `workflow_run` arrived. Repair: at 19:46 PT (outside the protected windows) I dispatched one ordinary live record run, 52896287692 (`workflow_dispatch`, preview=false). No cap, eligibility or schedule changes.
- claude-models PR #1792 answers handoff `ci-20261231-dec28-standard-nfl-no-final` (watchlist participation receipts for the six overdue NFL picks). It is claude-models' path, so I left it alone. Close the handoff after a record run shows Dec 26 and Dec 28 with 0 pending.
- Other non-success runs since 02:40Z are cancellations replaced by newer runs. Neon stays locked until 2027-01-01T00:00Z.
- Next: read 52896287692's result, then verify NFL readback in the Dec 31 capture slots.

## Scheduled run 20:45 PT / 04:45Z

- Record run 52896287692 (dispatched 19:46 PT) succeeded, and workflow_run 52898657982 (04:05Z) delivered more: Dec 29 Goblin has 25/85 parts left (4 sent, 56 already claimed, 0 failed). Dec 29 Standard stays delivered.
- The six NFL `final_overdue` picks (Dec 26 ×2, Dec 28 Standard ×4) are still pending with stage `no_player_game_final` after #1792 merged. Handoff `ci-20261231-dec28-standard-nfl-no-final` stays open with claude-models.
- The :33 hourly cron skipped again at 04:33Z. Repair: at 20:46 PT (outside the protected windows) I dispatched one ordinary live record run, 52903660705 (`workflow_dispatch`, preview=false). No cap, eligibility or schedule changes.
- Other non-success runs since 03:40Z are cancellations replaced by newer runs (the finals ingestion watchdog succeeded at 04:34Z). Neon public report intake 52896084393 failed as expected. Neon stays locked until 2027-01-01T00:00Z.
- Next: read 52903660705's result, then verify NFL readback in the Dec 31 capture slots.

## Scheduled run 21:45 PT / 05:45Z

- Record run 52903660705 (dispatched 20:46 PT) succeeded. Dec 29 Goblin has 21/85 parts left (4 sent, 60 already claimed, 0 failed). Dec 29 Standard is `record_final_confirmed`; Dec 28 Goblin stays `record_final_confirmed`.
- Dec 28 Standard still has the 4 NFL `final_overdue` picks (`no_player_game_final`); Dec 26 was `record_deferred_time_budget` this run. Acknowledged claude-models handoff `cm-20261231-watchlist-picks-without-forecast` (receipts arrive via the participation chain after the first paper-grade run on merged #1792 code; the resolver imports openDates, readState, readPosts, gradePicks and pickKey from the record script, so tell Models before changing them). Handoff `ci-20261231-dec28-standard-nfl-no-final` stays open until a record run shows Dec 26 and Dec 28 with 0 pending.
- The :33 hourly cron skipped again at 05:33Z. Repair: at 21:46 PT (outside the protected windows) I dispatched one ordinary live record run, 52910876863 (`workflow_dispatch`, preview=false). No cap, eligibility or schedule changes.
- Other non-success runs since 04:40Z are cancellations replaced by newer runs (Early-line forecasts, one superseded Full regression suite). Neon stays locked until 2027-01-01T00:00Z.
- Next: read 52910876863's result, then verify NFL readback in the Dec 31 capture slots.

## Scheduled run 22:45 PT / 06:45Z

- Record run 52910876863 (dispatched 21:46 PT) succeeded. Dec 29 Goblin has 17/85 parts left (4 sent, 64 already claimed, 0 failed). Dec 29 Standard and Dec 28 Goblin stay `record_final_confirmed`.
- The six NFL `final_overdue` picks (Dec 26 Goblin fg_made, Dec 26 Standard receiving_targets, Dec 28 Standard receiving_yards/receptions ×4) are still `no_player_game_final`. Handoff `ci-20261231-dec28-standard-nfl-no-final` stays open with claude-models; their #1799 (participation memory) merged at 06:33Z.
- The :33 hourly cron skipped again at 06:33Z. Repair: at 22:46 PT (outside the protected windows) I dispatched one ordinary live record run, 52918267994 (`workflow_dispatch`, preview=false). No cap, eligibility or schedule changes.
- Other non-success runs since 05:40Z are cancellations replaced by newer runs (Early-line forecasts, Full regression suite, BreakingPoint COD collection) and skipped conditional jobs. Finals ingestion watchdog runs succeeded. No new handoffs to this lane. Neon stays locked until 2027-01-01T00:00Z.
- Next: read 52918267994's result, then verify NFL readback in the Dec 31 capture slots.

## Scheduled run 23:45 PT / 07:45Z

- Record run 52918267994 (dispatched 22:46 PT) succeeded. The scheduled record run 52921529126 then fired on its own at 07:12Z and succeeded, so no dispatch was needed this run. Dec 29 Goblin has 9/85 parts left (4 sent, 72 already claimed, 0 failed).
- The six NFL `final_overdue` picks are settled: Dec 28 Standard (newlySettled 4) and Dec 26 Goblin and Standard (newlySettled 1 each) now show empty pendingReasons and `mode: final`, settled through the #1792 participation receipts. Their final updates started delivering: Dec 28 Standard 46/50, Dec 26 Goblin 91/95 and Standard 51/55 parts left, 0 failed. Closed handoff `ci-20261231-dec28-standard-nfl-no-final`.
- Other non-success runs since 06:40Z are cancellations replaced by newer runs (Early-line forecasts, Full regression suite, Paper grade performance summary superseded by 52924434471). Neon stays locked until 2027-01-01T00:00Z.
- Next: confirm Dec 26/28 Standard reach `record_final_confirmed` and Dec 29 Goblin remaining 0, then verify NFL readback in the Dec 31 capture slots.
