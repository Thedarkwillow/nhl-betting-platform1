# Native NBA PrizePicks offers: authorized alternatives

Status 2026-12-06 (Pacific). The Odds API stays the primary NBA research board (AGENTS.md, NBA primary-source policy). This note records what each route can and cannot prove. No new calls were made for this note.

| Route | Access today | Native offer ID | Tier (Standard, Goblin, Demon) | Offered sides | Payout and settlement | Cost |
| --- | --- | --- | --- | --- | --- | --- |
| The Odds API `us_dfs` PrizePicks quotes (current primary) | Subscribed | No | Not proven | Third-party quote of the line only | Not included | Existing quota |
| PrizePicks partner endpoint, league 7 | Serves NHL (8), NFL (9) and esports leagues; NBA not served to this access (earlier recovery runs; do not call it repeatedly) | Yes, when served | Yes (`odds_type`) | Yes (`allowed_wager_types`) | Platform rules page, not per offer | None |
| Underdog native (NBA) | Collected by the native Underdog morning workflow | Yes (Underdog ids) | Not applicable (Underdog has its own payout model) | Yes | Platform rules page | None |
| The Odds API `us_dfs` Underdog quotes | Subscribed | No | Not applicable | Line only | Not included | Existing quota |
| PrizePicks consumer app endpoints | Not authorized: access-controlled and outside provider terms | — | — | — | — | — |
| Paid aggregators carrying PrizePicks lines (for example OpticOdds or SportsGameOdds) | Not subscribed | Sometimes | Sometimes | Usually | Not included | Requires owner approval and a purchase |

## What this means

- **Two independent sources per platform.** Underdog NBA already has two (native Underdog plus The Odds API). PrizePicks NBA has one third-party source (The Odds API) and no native source.
- **Only one no-cost route to native PrizePicks NBA offers exists:** the partner endpoint serving league 7. That needs NBA entitlement from PrizePicks for this partner access. That is an owner action, not something to work around.
- **Until then,** NBA PrizePicks rows from The Odds API stay labelled third-party research quotes. They never prove a native offer ID, tier, payout or availability, and they never qualify as native offers.

## Owner actions

1. Ask PrizePicks to extend the partner access to the NBA league (league 7). If granted, the existing partner collector needs only its league list extended, plus one entitlement verification run.
2. Optionally approve a paid aggregator if a second PrizePicks NBA source is worth the cost. No purchase is made without that approval.
