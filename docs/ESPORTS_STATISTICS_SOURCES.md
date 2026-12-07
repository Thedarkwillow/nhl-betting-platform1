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
