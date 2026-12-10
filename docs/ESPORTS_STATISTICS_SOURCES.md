# Independent esports statistics sources (status 2026-12-06 Pacific)

| Source | Titles | Per-map player statistics | Identity fields | Current status | Use |
| --- | --- | --- | --- | --- | --- |
| OpenDota (free) | Dota 2 | Kills, deaths, assists, last hits, hero; tournament lobbies | Pro account id, team tag and name | Live; 76 of 134 partner Dota 2 offers bound with 10 or more tournament maps each | Bindings and research estimates (`scripts/esports-dota-bindings.cjs`) |
| BDL archive (owner-authorized trial, restricted R2) | CS2, Valorant, Dota 2, LoL | CS2: kills, deaths, assists, headshot %, ADR, KAST, rating, clutches, first kills. Valorant: agent, kills, deaths, assists, head shots, ACS-style combat score. Dota 2: hero, role, kills, deaths, assists. LoL: champion, role, kills, deaths, assists, creep score | BDL player id and nickname; map id; Valorant includes team and enemy team | 2026 only and thin (CS2 340 player-map rows over 55 maps; Valorant 70 rows over 41 maps; Dota 2 348; LoL 290). Collection stops at the trial cutoff (2026-12-07 00:00 Pacific); archive-only afterwards | Historical research for CS2 and Valorant; no ongoing feed |
| GRID Open Access (key configured, no-charge confirmed) | CS2, Dota 2, LoL, Valorant | Series state includes per-game player kills and deaths | GRID series, team and player ids | Central-data query returned 0 CS2 series for the last week (total count 0, run 47712515252): open access does not cover current competition | Not usable for current offers |
| PandaScore (key configured) | All five | Free plan: fixtures, teams and rosters; per-map player statistics need a paid plan | PandaScore ids | Switches off until the owner obtains written permission and no-charge confirmation | Fixtures and series identity only, once enabled |
| DataSportsAPI | Unknown coverage | Unverified | Unverified | Legacy preflight workflow retained for migration; not yet evaluated | Pending |

## Conclusions

- **Dota 2** has a live, free, independent per-map source (OpenDota). It needs series and map-order binding to the partner offer before forecasts can be frozen and graded.
- **CS2 and Valorant** have no ongoing free source of per-map player statistics. The archived BDL rows support historical research only. An ongoing source needs one of:
  - GRID access beyond open data (application or paid).
  - A paid PandaScore statistics plan.
  - DataSportsAPI, if its coverage and terms fit.

  Each requires owner approval; no purchase is made without it.
- **HLTV, VLR.gg and similar sites** are not used: their terms do not permit automated collection.
- **Prospective esports freezing stays off** until a title has nonempty offers, independent player and series bindings, and an independent source for grading results.

## Per-source permission review (December 7, 2026 Pacific)

Each source was checked individually. "Verified" means the provider's own terms or documentation were read on this date. Nothing here was purchased, and no restriction was bypassed.

| Source | Title(s) | Access route | Terms status | Decision |
|---|---|---|---|---|
| HLTV | CS2 | Website only | Terms do not permit automated collection (recorded 2026-12-06) | Not collected. |
| bo3.gg | CS2 (also others) | Website | Owner-reported full permission (2026-12-07 17:29 PT) | Permitted: collection, research and publication. |
| vlr.gg | Valorant | Website only | Terms do not permit automated collection (recorded 2026-12-06) | Not collected. |
| GRID (grid.gg) Open Access | CS2, Valorant, LoL, Dota 2 | Authorized API key, no-charge confirmed | Open Access returned 0 CS2 series; Valorant/LoL data beyond open tier needs application or payment | Keep open-tier collection; no paid upgrade. |
| OpenDota | Dota 2 | Public API (no key needed; free tier 50,000 calls/month, 60/min per OpenDota's 2018 API notice) | Free tier for community developers; Premium tier requires payment | In use (live bindings). Stay within free tier. |
| STRATZ | Dota 2 | GraphQL API with a free token | Free token confirmed by third-party listings; STRATZ's own API terms could not be fetched from this session | Deferred by owner on Dec 7; do not request a token or collect. OpenDota remains primary. |
| gol.gg | LoL | Website | Owner-reported full permission (2026-12-07 17:29 PT) | Permitted: collection, research and publication. |
| Oracle's Elixir | LoL (and Valorant) | Downloadable CSV files | Widely used downloadable dataset; licence page could not be fetched from this session | Not collected until the download terms are read on oracleselixir.com. |
| BreakingPoint (breakingpoint.gg) | COD | Website | Owner-reported full permission (2026-12-07 17:29 PT) | Permitted: collection, research and publication. |
| Cito API (citoapi.com) | COD (CDL), CS2, LoL, Dota 2, Valorant | REST API key | Verified terms (citoapi.web.app/terms): analytics, research and tools for individual bettors and DFS permitted; sportsbook/bookmaker use prohibited; no redistribution as a feed; free tier 500 requests/month, 10/minute, 30 days of history, no card. Cito describes itself as an independent aggregator of publicly accessible sources, not a rights-cleared feed. | Eligible for internal research within verified free limits; owner reports existing GitHub secret CITO_API; zero-credit entitlement check pending. Derived results only; no raw redistribution; provenance flagged as aggregator. |

**Cito provider identity:** Cito API, citoapi.com (docs and terms hosted at citoapi.web.app), governing law Illinois, contact legal@citoapi.com. No separate legal entity is named.

**Owner actions needed (no purchases):** No new Cito key or STRATZ token requested. Verify the existing Cito secret via zero-credit readiness; STRATZ is deferred. Preserve the separately recorded source permissions and restrictions.

### DataSportsAPI HTTP 402 (December 7, 2026 Pacific)

Collection worked through December 6 (23 requests a run with CS2, Dota 2 and LoL games). From the December 7 08:29Z run ([47780845269](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/47780845269)) the first request returns 402 and the collector stops after it, as designed. A third-party review of the provider's plans describes free access as a short no-card trial whose keys return 402 after expiry until a paid plan starts. That matches what we observe. No purchase is approved, so the daily schedule is paused (manual dispatch kept) and the archived rows remain usable. Re-enabling needs the owner to approve a plan or confirm a still-free entitlement.

### Owner-reported permission: bo3.gg, gol.gg, BreakingPoint (December 7, 2026 Pacific)

The owner reports that bo3.gg, gol.gg and BreakingPoint each granted full permission (17:28 PT, confirmed as full at 17:29 PT). This is owner-reported provider permission; the written permissions are held by the owner. Collection, research use and publication are permitted. As ordinary courtesy, collectors still identify themselves, honor each site's robots.txt crawl delay (gol.gg: 30 seconds), and stop on 401, 403 or 429. Every archived record keeps its URL, observation time and response digest.

**Recon (run [47963360543](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/47963360543)):** gol.gg serves static HTML stat tables; BreakingPoint embeds structured Next.js data (maps, players, events, match pages); bo3.gg's edge returns 403 to GitHub-hosted runners on the first request. bo3.gg collection needs an allowlist or API access from bo3.gg; the block is not bypassed.

### Owner-reported permission: all esports sources (December 10, 2026 Pacific)

On 2026-12-10 04:58 PT the owner reported having access permission for all of the listed esports sources, which covers HLTV, VLR.gg, bo3.gg, Oracle's Elixir and Liquipedia. As with the December 7 report, this is owner-reported permission and the owner holds the written permissions. It supersedes the earlier "terms do not permit automated collection" decision for HLTV and VLR.gg. Collection still stays within technical access controls: collectors identify themselves, honor robots.txt and crawl delays, and stop on 401, 403 or 429. A block at a site's edge (such as bo3.gg's 403 to GitHub-hosted runners) is never bypassed. It needs an allowlist or API access arranged with the site. Structure-only recon of HLTV and VLR.gg comes first (`esports-permitted-site-recon.yml`, sites `hltv vlr bo3`).
