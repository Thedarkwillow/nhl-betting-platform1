# Early-line watch: new NBA/NHL/NFL props forecast on drop (2026-12-14 UTC)

Owner request (Willow, 2026-12-14 01:37 UTC): have the models look at new props as soon as they drop, since opening
lines are often the softest, and track how the line moves afterward to measure whether early lines are an edge.
Owner decision (2026-12-14 01:39 UTC): the free PrizePicks partner NBA board may be polled every 15 minutes for this
watcher (recorded in AGENTS.md). Task ID: EARLY-LINE-WATCH (coordination/claude-models.json).

## What runs
- `.github/workflows/early-line-watch.yml`, every 15 minutes (UTC :12/:27/:42/:57), skipped inside 05:50-07:40 and
  08:50-10:40 PT.
- **watch** (`scripts/early-line-watch.cjs`, `src/early-line-ledger.cjs`): one free read each of the PrizePicks partner
  NHL, NFL and NBA boards and one native Underdog read per poll; one attempt each, no retries. Compares the pregame
  board with the stored state and appends an event doc to `morning/early-line-v1/<date>/events/<n>.json`:
  `new_offer` (with `newFamily` = first time this player/game/market/tier was seen, i.e. an opening line; first-seen
  clock, source observation clock and PrizePicks board time), `line_change`, `removed`, `reposted`. A failed source is
  never recorded as a removal. The first poll of each Pacific day writes `base.json` carried from yesterday; with no
  earlier state, or for a scope seen for the first time, the board is seeded and nothing on it counts as new.
- **score** (`scripts/early-line-score.cjs`): when a poll found new offers (and on an hourly sweep), forecasts each new
  offer at its first-seen line: same identity join and row rule as the morning freeze, then frozen V1-V4 and
  development V5 through the same frozen calls the 07:45/10:45 snapshot makes. Writes
  `morning/early-line-v1/<date>/scores/<digest>.json` plus an index marking every pending offer handled.

## Scheduling fix (2026-12-15 UTC)
GitHub cron fired only 2 of ~88 planned polls between 2026-12-14 02:12 and 2026-12-15 01:00 UTC (runs 49354743271 and
49356628225, both inside a protected window). `scripts/early-line-keeper.cjs` now runs as one long job that polls at
UTC :12/:27/:42/:57, dispatches `early-line-score.yml` when a poll finds new offers (and hourly at :57), and dispatches
its own successor after about 5.5 hours. A cron at :12/:42 restarts the chain if it breaks; a run that finds a live
keeper exits at once.

## Live evidence so far
- Run 49194579485 (dispatch): baseline seeded with 1,964 pregame offers.
- Run 49196452349 (dispatch): 2 new Underdog NBA offers (1 opening line) recorded; score job 151343986806 froze both
  with V1-V4 and V5 in 45 minutes (setup ~7 minutes, V1 6, V2 6.5, V3 10, V4 14.5 minutes).
- PrizePicks NBA returned HTTP 429 on both live polls (read last, right after NHL/NFL); reads are now spaced 15 s,
  rotated (#1166, #1168) and offset from the esports watch (#1169).

## Keeper evidence (2026-12-15 UTC)
- Keeper run 49436065785: 23 polls on time from 01:13 to 06:42 UTC, 0 failures, 23 score dispatches, handed off to
  run 49481546755. PrizePicks NBA read OK on 16 of 23 polls (7 HTTP 429); NFL also hit 429 on some polls.
- Poll 1 (01:13 UTC) came about 23 hours after the previous successful poll, so its 9,290 "new" offers (6,986 new
  families) may have opened at any time in that gap. It ran before #1195, so these events carry no afterGapMinutes
  label: edge analysis must exclude event doc 0 of 2026-12-14 (Pacific) by its timestamp. Later polls found 14 to
  1,776 new offers each (median about 170).
- Score run 49436254928 (132 min): 8,865 pending, 4,511 identity-joined, 3,976 scored with V1-V4 and V5
  (PrizePicks NHL/NFL standard, goblin, demon; Underdog NBA/NHL/NFL standard and alternates). Not joined: 3,863
  unmapped or unsupported markets, 491 identity not resolved; 526 had fewer than 7 prior appearances. V4 took 66
  minutes and V3 39 minutes of the run. A later run hit the 150-minute limit; the Models lane capped a run at 3,000
  pending events, soonest game first (#1202).

## What it never touches
6/9 AM captures, paper-cal-v1 freezes, challenger-pregame-v1 snapshots, frozen model code, qualification inputs, the
Odds API budget. No paid requests. Logs carry counts only; raw rows stay in the restricted archive.

## Known limits
- Each forecast is frozen at the score job's clock for the line first observed. The score job loads ~11 minutes of
  history before scoring, so forecasts land roughly 15-30 minutes after a drop is detected.
- PrizePicks Goblin/Demon sides follow the shared `offeredSides()` (Higher only) until the Models lane fix lands.
- GitHub cron can start late; a late poll only delays detection, it never back-dates a first-seen clock.

## Acceptance (pending)
- [x] Baseline seeded on main (run 49194579485).
- [x] Polls record new offers, line changes, removals and reposts (keeper run 49436065785).
- [x] Score runs archive early-line forecasts with V1-V4 and V5 (runs 49196452349, 49436254928).
- [ ] Keeper chain keeps running across handoffs for 2 days.
- [ ] Opening-line vs later-line edge report once early rows are graded (follow-up).
