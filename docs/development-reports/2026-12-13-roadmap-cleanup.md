# Roadmap cleanup — 2026-12-13 (Claude Infrastructure)

The owner approved a cleanup pass on the master roadmap on 2026-12-13. Each lane reviewed its own items, and an item was checked off only when its existing acceptance text was met by verified production evidence.

Result: 157 → 158 completed, 459 → 452 pending (7 retired, 1 checked off, 1 added).

## Checked off

- **RP-MORNING-EXTERNAL-DISPATCH-49**: The Cloudflare worker dispatches the direct PrizePicks partner, native Underdog and Odds DFS collectors inside the actual Pacific hour, and the receipts are read back. The Dec 13 06 and 09 PT slots have verified receipts, and later attempts reuse them without new requests. Run links are in [ROADMAP_COMPLETION_EVIDENCE.md](../ROADMAP_COMPLETION_EVIDENCE.md).

## Retired (PickFinder-dependent; PickFinder retired Nov 28 2026)

ESP-062, ESP-063, ESP-066, ESP-067, ESP-068, ESP-069 and ESP-071 all scope PickFinder Premium tabs, exports or player-detail pages. The esports lane confirmed it has no objection. Independent replacement work stays under SRC-PF-01. ESP-064, ESP-065 and ESP-070 are kept because they cover independent or free-source work.

## Reworded

- **RP-ESPORTS-KILL-MODELS-82** and **RP-ESPORTS-BINDING-90**: the CS2 history source is now the Kaggle ektarr dataset; the BreakingPoint CS2 stats were placeholders. RP-ESPORTS-KILL-MODELS-82 also notes that the COD half was graded on Dec 12 (85 rows; Standard Brier 0.2333 vs league average 0.2339).

## Added

- **RP-V5-EVAL-CHAIN** (Claude Models): V5 evaluation hasn't run since 2026-12-12 04:52 UTC because its workflow_run trigger no longer fires.

## Reviewed and left open

These items have evidence that isn't complete yet.

- **RP-MORNING-LATE-RECOVERY-50**: the Dec 13 07 PT late-recovery run ([49125470637](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49125470637)) verified 7 original-slot scopes, flagged 3 missing esports receipts, and recovered none (manual_recovery_no_verified_scopes). A real recovered partition hasn't been observed yet.
- **RP-CLOUDFLARE-SCHEDULE-MIGRATION-72**: the worker dispatched weather (03:20), calibration grade (01:20), paper grade, challenger evaluation, esports collectors and context readiness across Dec 12–13. Finals and publishing still run through workflow_run chaining rather than from the worker, so the "every listed workflow" clause isn't met.
- **RP-SCHEDULER-FAILURE-SUPERVISOR-71**: still needs a redispatch after a genuine failure, plus a real Discord delivery.
- **RP-DISCORD-EXTERNAL-127-PRODUCTION**: production alerts deliver (55 sent, 0 failed in 24 h on Dec 12). The approval-artifact producer RP-QUALIFICATION-ARTIFACT-130 and the qualification transition integration are still open.
- **Models items** (Claude Models review): none ready. RP-CHALLENGER-V2-86, V3-97, V4-102, V4-RESERVE-123, V5-124 and RP-GOBLIN-PROBABILITY-129 each need ≥10 untouched slates and ≥300 rows; the most any slice has is 2 slates. RP-PAPER-DAILY-GRADE-65 and RP-PENDING-BACKLOG-128 still have 404 completed-event rows marked unresolved_settlement (NHL 382, NBA 22).
- **Esports items** (Claude Esports review): none ready. CS2 needs a chronological backtest, plus grading on a newer Kaggle version. Valorant needs offered-line grading. Dota has 8 pending rows with no OpenDota evidence. LoL has no offers in the offseason. bo3.gg and HLTV return 403.

## BALLDONTLIE items retired (owner answer, Dec 13 12:24 PT)

Willow confirmed that the BALLDONTLIE trial is no longer active. The 14 items that need live trial access are retired: RP-BDL-BULK-TRUSTED-FALLBACK-40 and RP-CURRENT-01-BDL-18, 20–31. These stay open: RP-CURRENT-01-NHL-CREDIT-BDL-SHOT-33, because it also covers PrizePicks credit capture, and RP-BDL-SHOT-PAIR-54 and RP-BDL-SECONDARY-BACKUP-55, which cover the BDL data already archived. Pending count after this change: 438.

## Source decisions (owner, Dec 13 12:44 PT: keep only free sources)

- **GRID:** kept, limited to its no-charge scope. Official LoL and Valorant data is free through Open Access; CS2 is paid. Riot Open Access terms exclude betting use, so only the owner-reported no-charge betting-research scope applies (ESP-025).
- **KashRock:** kept, limited to the free Sandbox (500 credits/day, CS2 player props and match discovery). Notes added to ESP-017 and ESP-022.
- **PandaScore:** dropped. The free plan has schedules and pre-match data only, and the pricing page says stats plans are not available for betting-related use. Note added to ESP-025.
- **DataSportsAPI:** dropped. The public listing now shows a 3-day, 100-request trial before paid plans. RP-NBA-DATASPORTS-SHOT-01 is retired, and RP-ESPORTS-SOURCE-MIGRATION-01 continues with OpenDota and GRID only.

Pending after these changes: 437.

## Earlier open questions (now resolved)

- **KashRock** (ESP-017, ESP-022), **DataSportsAPI** (RP-ESPORTS-SOURCE-MIGRATION-01), and **PandaScore and GRID** (ESP-025): the owner will keep only the free ones; this is being confirmed.
