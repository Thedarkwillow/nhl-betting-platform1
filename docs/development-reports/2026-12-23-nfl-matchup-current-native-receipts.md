# Current NFL detail receipt selection — 2026-12-23 PT

## Production evidence and scope

- [Ordinary daily matchup job](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51420332550/job/158886991565) emitted `stale_nfl_team_event` for NFL. NBA already had a packet; NHL matchup packet unavailable. Zero paid requests.
- The separate NFL historical detail build hard-coded native digest `0026b5503334d22d9e314bd047b02fbc127f57cdb1721c247cc65d592070e626`, limiting its PBP/weekly reconciliation even when newer native and PBP material was available. This is not evidence that fresh PBP had already passed participant reconciliation for more games.
- Current committed native health 2026-12-24T04:24:29.052856Z reports 224 completed-score games, 15,504 player-game rows, 39,071 roster IDs, archive digest `d36e29db110d3c0e7dc0abc2883ebfe598a35ae9e0e5e0092c92dab5b5f2e612`. These are publisher-source counts, not prospective original-offer or independently confirmed participation counts.

## Narrow repair

The existing website detail builder resolves the checkout revision exactly once, loads the committed health pointer and corresponding content-addressed archive at that same Git revision, and requires active-year observed status, exact hash, count/kind/scope, valid game/clock consistency, and real native/health observations within 48 hours of collection. It passes the selected digest through the existing weekly-roster/snap/PBP reconciliation and exposes original source observation clocks. No fallback to the stale pin, no extra downloads, no new schedule or workflow changes. Source's lack of pregame roster/settlement verification remains explicit. Previously archived predictions and historical pins in the separate offline replay helper remain unchanged.

## Verification and remaining gap

11/11 local Python unit tests pass, including an isolated temporary Git receipt and altered-byte failure (no remote provider calls). Hosted checks and subsequent ordinary website detail readback remain required; no live recovery count asserted. The separate team-yard desk still pins 336 rows/168 games from Nov29 and stamps its true old clock; that stale rejection is correct. Do not fabricate fresh team totals or assign present-day timestamps to old material. Recover actual current team-yard evidence separately through the existing permitted source, respecting no duplicated requests, and verify downstream immutable matchup packet. Neither current pregame actives, injury completeness, qualification, nor predictive accuracy is established by this historical repair.
