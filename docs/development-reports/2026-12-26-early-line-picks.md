# Early-line picks sent as props drop (2026-12-26)

Requested by Willow ("we should start looking at props early", then all sports and markets the watcher covers). Tasks:
EARLY-LINE-WATCH, RP-DISCORD-EXTERNAL-127-PRODUCTION. Every message is labelled research. No gate, frozen model, frozen
forecast, watchlist or recommendations route changes.

## What it does
1. **Pick.** After each early-line score, `scripts/early-line-picks.cjs freeze` reads the forecasts already frozen at the
   first-seen line. It keeps V1's side when V1 is at least 10 points from 50%, the line is a genuine opening line with no
   polling gap, that side is offered, the player is not ruled out, the line has not moved, and the game is more than
   45 minutes away. Where the platform states the payout, V1's own number must also clear that payout's break-even.
2. **Freeze.** The pick is written once to the restricted archive with its first-seen time, line, side, payout and gate
   status before anything is sent.
3. **Send.** The existing Discord delivery run (every 15 minutes) re-checks the line against later polls, fixes the exact
   message and sends it to that platform's new-props channel.
4. **Grade.** Only picks with a verified Discord receipt are graded, all of them, at the posted line. Results are posted as
   they settle, then as final, always with the payout beside the rate.

## Limits
- NBA, NHL and NFL. PrizePicks Standard and Goblin, and Underdog. Demons are excluded by the actual offered side's tier. Esports stays with its own lane.
- Per game and platform: two Standard picks and one each of Goblin and Underdog changed-payout. One per player.
- Tiers take turns inside a message, because Goblins always show the highest probabilities and would fill it.
- Five picks per message, two messages per platform and sport per run. This is separate from the shared four-message
  limit, so no sport is starved by another.
- A prop takes about 45 to 75 minutes from drop to message: scoring takes 30 to 35 minutes, then the next delivery run.
- Nothing is frozen or sent from 05:50 to 07:40 or 08:50 to 10:40 PT.

## Gate status on each pick
Read from `data/model-qualification.json` for the exact V1 revision, platform, tier, sport and market:
- **not passed**: the slice fails, or has no evidence for, any part of the record gate.
- **record gate passed, calibration pending**: qualified, still qualified on settled slates, and better than a coin flip.
- **passed every model gate**: the above plus an approved independent calibration. No slice is there today.

Even a pick that passes every model gate stays in the research channel. The recommendations channel also needs the
full-context check, which this work does not touch.

## The fixed NHL rule is separate
The NHL opening-line test in the [sellable hit rate plan](2026-12-26-sellable-hit-rate-plan.md) counts every eligible
archived forecast from December 27. The posted picks are a capped subset and must not be used to judge that rule.

## Evidence so far
Original read-only preview (before tier exclusion and gate fix) on the live archive, 2026-12-26 01:20 PT ([PR 1615](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1615)):
7,170 recent forecasts gave 156 candidates and 12 picks after the limits: PrizePicks 9, Underdog 3. Five were NBA Goblins from
slices that pass the record gate. None was fully qualified. Of the rest, 2,231 lines had already moved or left the board and
2,915 were extra rungs or first seen after a polling gap.

## Independent ChatGPT review

Three regression assertions reproduced disabled Demon selection/replay, incorrect gate lookup and per-game caps when the offered side tier differs from the board tier. Fixed selection, delivery and cached-plan validation to use the actual tier, with no Demon publication; actual Goblin Lower remains eligible. All 12 targeted tests pass. Original preview is not evidence of the repaired scope; rerun hosted read-only preview and require live receipt before any completion claim. No frozen models, approvals, or full-context gate changes.

Follow-up review: cached send plans could be retried after a newly observed line move, and the message could mistake freeze time for an actual board receipt. Both red regressions now pass: freeze retains the exact successful scope receipt, delivery requires a nonfuture receipt at most 40 minutes old, and a moved cached plan is suppressed without rewriting it. 13/13 targeted tests passed. The prior repaired read-only preview (run 51929922099) observed 7,939 forecasts, 195 candidates and 14 picks with three disabled-tier rejections; no paid requests or sends. Rerun for this follow-up head before merge.

## Live verification, 2026-12-28 17:27 PT

Discord delivery runs report `earlyLineResearch` sends, and only picks with a confirmed Discord receipt are graded. All eight grade
runs since December 26 succeeded. Counts from the read-only preview on PR 1691, six slates, 174 settled, 7 void and 61 pending:

| Group | Record | Rate | Value after payout | Needs |
|---|---|---|---|---|
| PrizePicks Standard | 34-28 | 54.8% | 54.8% | 54.3% |
| Underdog Standard | 21-15 | 58.3% | 58.3% | 53.5% |
| Underdog changed payout | 22-11 | 66.7% | 52.7% | 53.5% |
| PrizePicks Goblin | 23-20 | 53.5% | payout unknown | unknown |

These samples are far too small to show an edge. None of the 12 picks the same preview would have frozen was fully qualified.
The grade log now prints this split by platform, sport and tier on every run (`byTier`).
