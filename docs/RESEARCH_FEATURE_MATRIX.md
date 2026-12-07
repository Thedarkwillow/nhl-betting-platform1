# Outlier and PickFinder replacement: feature-by-sport matrix

Audit date: 2026-12-06 (Pacific). Source of truth for acceptance remains [the parity register](INDEPENDENT_RESEARCH_PRODUCT_PARITY.md) (RP-01 to RP-10) and the master roadmap. PickFinder and its retired Cloudflare backup stay disabled.

Status codes, per cell:

- **V**: verified on the deployed site with an evidence link in the roadmap.
- **C**: code present in `assets/` (file named), deployed-site behaviour not yet re-verified in this audit.
- **D**: data archived or collected, no website feature yet.
- **M**: used in model intake or the challenger evaluation.
- **N**: not found in code or data.
- **B**: blocked by rights, entitlement or an owner action (reason given).
- **–**: not applicable.

Sports: NBA, NHL, NFL, ES (CS2, Valorant, Dota 2, LoL, COD).

| Feature (register ID) | NBA | NHL | NFL | ES | Evidence and gaps |
| --- | --- | --- | --- | --- | --- |
| Player game logs and L5/L10/L15 (RP-03) | D | C | C,M | D (Dota 2 maps) | `independent-player-history.js`, `nhl-position-details.js`; NBA box scores archived (cdn.nba.com), no NBA viewer verified |
| Season and H2H splits (RP-03) | D | C | C | N | `independent-player-history.js`, `archived-player-profiles.js` |
| Home/away splits (RP-03) | D | C | C | – | venue in history context and `prop-research-detail.js` |
| Rest and back-to-back splits (RP-03) | N | N | N | – | Gap: not built yet; schedules are archived for NBA, NHL and NFL |
| Historical hit rate at a chosen threshold (RP-03) | D | C | C | N | streaks in `independent-player-history.js`, `current-prop-research.js` |
| Opposing defense and defense vs position (RP-03) | M (shadow) | M (shadow) | C,M | N | frozen `positionShadow` and `teamMatchupShadow`; evaluated in challenger run, worse than shrunk base so far |
| NBA shot charts and shot-zone defense (RP-03) | C,M (shadow) | – | – | – | `archived-player-profiles.js`; `shotZoneShadow` frozen but 0 graded rows yet |
| NHL shot suppression and strength splits (RP-03/08) | – | D,M | – | – | special-teams archive (shift charts) used by `specialTeamsExposure` challenger |
| NFL target and carry share, team volume (RP-03/08) | – | – | M | – | `workloadShare` challenger; red-zone usage only in offline nflverse play-by-play study |
| NFL snap counts and routes (RP-08) | – | – | B | – | publisher rights (PFR snap counts; FTN participation CC BY-SA) need an owner decision |
| NFL weather (RP-08) | – | – | M (shadow) | – | frozen `weatherShadow` (NWS); Brier 0.2488 on 255 rows, one slate, inconclusive |
| Injuries and confirmed lineups (RP-03) | C | C | C | N | `independent-live-desk.js`; NHL goalie and injury context collected |
| Opening, current, closing lines and movement (RP-02) | D | C | C | D (partner captures) | immutable board ledger; `independent-research.js` movement |
| New, removed and reposted props (RP-07) | C | C | C | D | `lineup-workspace.js`, `independent-research.js` |
| Sportsbook consensus and two-sided prices (RP-04/06) | D | C | C | N | Odds API quotes archived; `independent-player-history.js` |
| Cross-platform PrizePicks vs Underdog (RP-04) | C | C | C | N | underdog comparison drawer in `index.html` |
| Standard, Goblin, Demon and alternate tiers (RP-01) | C | C | C | D | tier filters in `paper-grade-performance-panel.js`; only Standard tier graded so far |
| Alternate-line probability distributions (RP-06) | N | N | N | N | Gap: challenger distributions exist offline; not published per offer |
| Public betting percentages (RP-04) | B | B | B | B | no authorized source with a named population and denominator |
| Payout and settlement verification (RP-05/10) | C | C | C | N | payout helpers and `accuracy-platform-evidence.js` |
| Correlation-aware 2–6 pick paper lineups (RP-05) | C | C | C | N | `lineup-workspace.js` |
| Advanced filters (RP-01) | C | C | C | N | `lineup-workspace.js`, `archived-player-profiles.js` |
| Model performance vs baselines (RP-09) | C | C | C | N | cohort panel (`paper-grade-performance-panel.js`); challenger-vs-baseline panel added in this sprint |
| Esports map and mode performance (RP-08) | – | – | – | D (Dota 2) | OpenDota per-map stats bound for 76 of 134 Dota 2 offers; CS2/Valorant need GRID series or PandaScore |

Next verification step: re-run the deployed-site check for every **C** cell and upgrade it to **V** with a run link, or record what is broken.
