# Claude Infrastructure takeover audit — 2026-12-12 (UTC)

Lane: `claude-infrastructure` (owner transition plan, 2026-12-12). Read-only verification plus bounded dry runs. No Neon writes, no paid requests, no frozen paths touched, no ChatGPT-claimed path edited. Roadmap status unchanged.

## Neon Valorant archive intake (ESPORTS-NEON-STEP4, still chatgpt-claimed)
PR #1097 merged 2026-12-12T06:34:16Z. Dry runs (`apply=false`, limit 100) of `neon-valorant-archive-intake.yml` on main:

| Start | Run | Indexed | Eligible | Maps | Player-maps | Skipped | Rejected |
|---|---|---|---|---|---|---|---|
| 1 | 48943862567 (chatgpt) | 100 | 0 | 0 | 0 | not_final 100 | 0 |
| 101 | 48945930536 | 100 | 100 | 251 | 2510 | 0 | 0 |
| 201 | 48946291116 | 100 | 100 | 243 | 2430 | 0 | 0 |
| 301 | 48946615350 | 100 | 100 | 253 | 2530 | 0 | 0 |
| 401 | 48946846080 | 100 | 100 | 256 | 2560 | 0 | 0 |
| 501 | 48947040791 | 100 | 100 | 256 | 2560 | 0 | 0 |
| 601 | 48947241275 | 21 | 21 | 53 | 530 | 0 | 0 |

Total: 621 indexed archives, 521 eligible matches, 1,312 maps, 13,120 player-map rows, 0 rejected, 0 duplicates, 0 paid requests.

Indexes 1–100 predate the collector's final-status flag (added in #1018, 2026-12-10); they are correctly skipped as `not_final` and need independent final evidence (claude-esports lane; never infer final from map stats). The `start=1` run exits 1 only because a batch with zero eligible rows fails closed.

Staging (Ohio, `cool-violet-62265442` / `br-royal-band-beb3c6j5`), read-only SQL via the Neon connector: `esports_archive.valorant_match_documents` 0 rows; `props.qualification_slices` 90; `props.qualification_runs` 1. Roles `pn_esports_archive_ingest` and `pn_props_ingest` exist with login and disjoint schema USAGE (esports_archive vs props) but **no password set**, so the writer secrets cannot yet be valid. Apply is blocked on the owner setting passwords in the Neon Console and storing the URLs as `ESPORTS_NEON_STAGING_WRITER_DATABASE_URL` / `PROPS_NEON_STAGING_WRITER_DATABASE_URL`, plus `ESPORTS_NEON_STAGING_WRITE_ENABLED=1`. The Oregon production project is not visible to the Neon connector used here.

## Morning captures
Cloudflare `nhl-board-dispatcher` dispatched `scheduled-direct-prizepicks-morning`, `native-underdog-morning-identity` and `odds-dfs-board-recovery` at 14:05/14:25/14:45Z and 17:05/17:25/17:45Z every day 2026-12-05 through 2026-12-11; all succeeded except odds-dfs 12-05 06:05 and 09:05 PT (later attempts succeeded). Spot check 2026-12-11 06 slot run 48798641884: NHL 1,149 rows and NFL 7,057 rows, `verified_scheduled_partner_readback`; Underdog run 48798641742: 9,118 source rows, `scheduledCaptureVerified`. `late-morning-board-recovery` dispatched 15:05Z and 18:05Z daily.

The "missed" runs are GitHub-native `schedule` events: the timezone-keyed crons fire roughly 15–17 hours late (e.g. 06:03 PT slot fired 23:04 PT; 09:xx slots fired 00:16–00:41 PT) and fail closed with no credits (handoff cm-2026-12-11-capture-cron-timezone). They add red failures but no capture gap. Repair belongs to whoever owns those workflow files after transfer.

## Discord (Elite Strikers)
`discord-bot-destinations.yml`, last 24 h: 34 completed production runs with a delivery summary; 15 `production_delivered`, 19 `production_no_new_delivery`; 55 named alerts sent, 0 unconfirmed claims, 0 failed. Run 48945544045: all six platform channels plus goblin watchlist `verified`; sent 4 (PrizePicks/Underdog newProps and lineChanges, namedObservation), 44 already claimed. No recommendations sent (no qualified model). Batching caps each run at 4 sends against a 240-candidate backlog.

## Ownership
chatgpt claims remain active (ESPORTS-NEON-STEP4 run 06:52Z today). Handoff `ci-2026-12-12-chatgpt-claim-transfer` asks chatgpt to release each claim. Order: audit (this report) → access verification → ownership transfer → automation shutdown.

## Access verified from Claude
- GitHub: repo read/write, PRs, workflow dispatch and job logs: yes. Listing Actions secrets/variables names: blocked by the session proxy.
- Neon: staging project ADMIN via connector: yes. Oregon production: not visible.
- Cloudflare, Discord bot, PrizePicks, Underdog, Odds API: only through existing GitHub Actions secrets (indirect, via workflows). No direct Claude access.
