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

## What it never touches
6/9 AM captures, paper-cal-v1 freezes, challenger-pregame-v1 snapshots, frozen model code, qualification inputs, the
Odds API budget. No paid requests. Logs carry counts only; raw rows stay in the restricted archive.

## Known limits
- Each forecast is frozen at the score job's clock for the line first observed. The score job loads ~11 minutes of
  history before scoring, so forecasts land roughly 15-30 minutes after a drop is detected.
- PrizePicks Goblin/Demon sides follow the shared `offeredSides()` (Higher only) until the Models lane fix lands.
- GitHub cron can start late; a late poll only delays detection, it never back-dates a first-seen clock.

## Acceptance (pending)
- [ ] First scheduled watch on main seeds the baseline.
- [ ] A later poll records new offers and line changes.
- [ ] A score run archives early-line forecasts with V1-V4 and V5 values.
- [ ] Opening-line vs later-line edge report once early rows are graded (follow-up).
