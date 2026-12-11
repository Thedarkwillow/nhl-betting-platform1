# ESPORTS-NEON-STEP4 · 2026-12-11 UTC

[PR #1064](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1064) owns apps/esports-neon and the esports-neon-app workflow.
Initial a1caf16d [build](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48886609095) and [regression](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48886608873) passed. The manual readback did not run.

Added an isolated initial schema, restricted reader group, and disposable PostgreSQL API tests. No acceptance claimed for live reads, ingestion, publishing or deployment.
Handoff for both Claude lanes on chatgpt/esports-neon-step4, responding to cm-2026-12-10-neon-split. See apps/esports-neon/sql/001_esports.sql. This schema covers match research only. Keep offer-level archives, model writers and restricted data separate. Coordinate before enabling any writers.
