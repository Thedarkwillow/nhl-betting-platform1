# Research a current offer using past stats

Use the current PrizePicks or Underdog threshold against independent game/map results. Three completed seasons and the active season are separate. Historical app-line archives are not a dependency for this workflow. Publish no restricted offer rows, assume no payout, and do not rank or place entries.

The Research Desk's **Research any current PrizePicks or Underdog line** card reads an authorized normalized JSON file locally. Nothing in that file is uploaded or saved by the page. A row gets a profile or an explicit unavailable reason. The page does not authenticate arbitrary local offers or source claims. Only populate and deploy automatic app adapters after verified board access, rights and canonical source crosswalks.

| Packet field | Contract |
| --- | --- |
| `kind` | `current_prop_research_inputs_v1` |
| `seasons` | Sport keys mapped to `{completed:["2023","2024","2025"],active:"2026"}`, using each sport or esports title's verified season or competition-window identifiers. Do not guess. |
| `offers` | Platform `PrizePicks` or `Underdog`, `source`, `sourceClass` (operator_native, operator_partner or local_observation), `sport`, `offerId`, non-ambiguous canonical `playerId`, `player`, `eventId`, `team`, `opponent`, `market`, `period`, compatible `rulesId`, optional exact `role`, `line`, `side` (higher/lower), `tier`, UTC `observedAt` and `startAt`, and `available`. |
| `history` | Canonical `sport`, `source`, `playerId`, `eventId`, `opponent`, `market`, `period`, `rulesId`, `season`, UTC `eventAt` and `availableAt`, `status` (played/dnp/missing), `value` (numeric if played). Optional `workload: {metric,value,unit}` must be an actual applicable workload, not a model estimate. |
| `defense` | Same scope, `source`, canonical `defense`, `role`, `eventId`, `season`, `eventAt`, `availableAt`, `allowed`, optional consistent `opportunities` and `opportunityUnit`. A per-opportunity average compares matched sums and stays unavailable if denominators are not comparable. Rows describe the same sample unit across a series. |

Esports rows and offers also include `segment: {id,kind,ordinalScope,map?,mode?}`. Exact map, map span, series and mode scopes stay distinct. COD map/mode rows require an explicit mode. NBA/NHL/NFL do not admit a segment. Fantasy/scoring rules always match by `rulesId`. Both-app comparisons require the same event, player, rule, market, period, segment, side and tier, with observations at most 30 minutes apart. Only the live-supplied threshold is used. A same day result still cannot enter until it is available before the chosen research clock and the target event has not started.

## NFL first connected history

For NFL full-game rushing yards use exact `sport:"NFL"`, `market:"rushing_yards"`, `period:"full_game"`, `rulesId:"nfl_full_rush_yards_v1"` and an independently verified GSIS player ID. The optional Pages package comes from content-addressed nflverse regular-season archives, with 2023–25 completed and 2026 active. It emits only the attributed NFL data and derived context. It does not publish or fetch the apps' offers.
Player form is conditioned on a positive recorded carry. Zero-carry/DNP activity is not certified. The opponent fallback uses recorded player rushing yards/carries by team-game, labeled **all rushers** including QB, not RB-only or independently reconciled team-stat totals. Prefer independently supplied exact role data when available. Current role, injury, snap and projected carries remain unavailable without another verified input.

The wider card works with supplied exact packets for NBA, NHL, NFL, CS2, Valorant, Dota 2, LoL, and COD. Automatic history/matchup feeds and provider-native offer ingestion for all their markets, periods, players, and modes are not yet complete. Blank profiles and missing-data flags are expected until those sources and crosswalks pass.
