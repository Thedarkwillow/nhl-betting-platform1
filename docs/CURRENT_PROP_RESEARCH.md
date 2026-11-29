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

## Research-only name and team matching

The operator does not need to supply a canonical athlete ID. In a local offer, omit `playerId` and/or `eventId` to request a lookup, or set `identityMatch: "name_team"` to check supplied canonical IDs. Keep the provider's own identifier in `offerId` or a separate source field, not `playerId`. Supply the full player name (exact handle for esports), team, opponent, and the scheduled UTC start. Optional `jersey` and `position` can disambiguate when corroborated. Conflicts abstain. Unavailable optional roster fields do not count as corroboration.

The browser can load published independent roster evidence for NBA, NHL and NFL when available. It uses independent schedule and roster proofs and the canonical NBA/NHL or NFL GSIS ID already attached to historical results. NBA ESPN roster names need a unique official NBA ID across at least two prior final box scores on the same team and an independently reconciled official NBA game ID. The roster is not the confirmed active lineup.

Authorized local packets may also include `identityEvents`, an array of `{sport,eventId,source,observedAt,startAt,teams,roster}`. Teams are two `{code,aliases?}` objects. Roster entries are `{playerId,name,team,jersey?,position?,matchRoster?}`, with `team` equal to the team's canonical code. Use the same canonical IDs and team codes in the history and opponent arrays. Evidence must match the exact future event and already have been observed by the offer timestamp, no more than 36 hours earlier. Ambiguous events, inconsistent snapshots at the same time, and mismatched IDs are withheld.

CS2, Valorant, Dota 2, League of Legends, and Call of Duty use exact case-insensitive handles on a supplied independent **match roster** (`matchRoster: true`). A standing team roster or a handle from a different title will not attach. The existing exact map, period, mode and scoring-rule requirements still apply to results. Missing or changed lineups need new evidence.

Name-and-team results are marked **research only** and excluded from the app-pair comparison. They are not shared-provider ID proof, active status, a model probability, or an automated scheduled board join. NBA, NHL, and esports history and matchup facts can be provided in the authorized local packet; missing exact scope data stays unavailable.

### Unattended morning archives and native Underdog

After an eligible 6 AM or 9 AM capture passes the existing immutable restricted-archive receipt checks, a separate step reads the bytes again, proves the source digest, matches the original player/event using independent roster evidence available at the capture clock, and saves a restricted create-only research mapping. The dashboard receives only counts. This is not a live ranking, a shared platform ID, bettor-specific availability, or a guarantee of market-history coverage.

Underdog also has a no-key, read-only [native public source](https://api.underdogfantasy.com/v1/over_under_lines) kept separate from the metered connector. It checks the HTTP evidence clock, original line and option IDs, active fantasy sides, exact threshold, and a future scheduled event. A slot claim requires in-hour archive readback on an actual scheduled attempt. A push or manual read can verify the native source but never counts as a scheduled capture. The public feed does not prove region or account entitlement, a complete board for a particular app user, or lineup payout.

## Profile splits

The exact-line card compares L5/L10/L15/L20, season and head-to-head groups using the same offered threshold and scope, and shows mean versus line. A streak stops on a known opposite outcome, tie, DNP or missing record. When the latest record is ungraded the streak is unavailable. These are archived observations, not proof of complete game-by-game coverage.

Optional `venue` must be explicit `home`, `away`, `neutral` or `unknown`. Missing venue stays unknown and does not enter a home/away cohort. Workload rows split at the median of comparable recorded workload on the latest ten stored observations, when at least four comparable played observations exist there. The output labels these as historical workload splits, not a prediction of minutes or an opponent adjustment. In the current built-in NFL packet, opportunities are market-specific. NBA/NHL minutes and esports workload require a qualifying local history source.

## Native minutes, ice time and esports history attachments

When offers are loaded, the card checks the official NBA/NHL history published with the site and attaches exact regular-season full-game stat results with recorded minutes or ice time. An offer needs the canonical player ID (supplied or resolved from the roster) and a supported exact rules key. For example, NBA points use `market:"points", period:"full_game", rulesId:"nba_full_stat_points_v1"`. NHL shots use `market:"shotsOnGoal", period:"full_game", rulesId:"nhl_full_stat_shotsOnGoal_v1"`. Other available keys are listed in `assets/current-prop-native-history.js`. Do not use full-game history on a period, fantasy score or differently settled offer. Only evidence already observed by the offer clock can attach. This uses archived actual minutes, never expected playing time.

For restricted esports history, select an authorized JSON bundle in the separate local history field. The card attaches exact rows to matching offers without editing the offer file. The bundle is `{"kind":"current_prop_esports_history_bundle_v1","packets":[...]}`. Each packet is `{"kind":"current_prop_native_history_v1","sport":"CS2","rows":[...]}`, with any supported title. Each row uses the history fields above plus `finalVerified:true` and `evidenceSha256` identifying the underlying final result. The player ID, market, period, rules, map scope and mode must match. COD requires a mode. A map span needs its own verified span total. The local import does not independently authenticate a supplied receipt or grant publication rights. Published esports player-map feeds stay unavailable until source permission and exact match bindings are established.

### File-free esports cards

Pages now checks the reviewed release manifest at `config/esports/current-card-history.json` and automatically loads supported history packets into matching cards when present. A release entry binds its title and allowlisted source to a content-addressed restricted object at `morning/esports-card-history/<TITLE>/<SHA256>.json`. It needs an identity-review digest and a permission-evidence digest for public card display. Restricted-only approval never publishes player records. COD imports also require the exact game edition and mode. A source-native map receipt is not proof of operator map order or player identity.

The public status file tells users what can load automatically. The manual upload is optional. It is not a prerequisite to source acquisition and never substitutes for verified identity or publication rights. Existing CS2, LoL and COD replay counts are historical context only, as are the OpenDota and Valorant archive checks.
