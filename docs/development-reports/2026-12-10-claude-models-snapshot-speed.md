# 2026-12-10 — Claude models lane: snapshot speed, NBA identity misses, sportsbook credits

Owner request (Dec 10, 11:19 PT): treat the 330-minute snapshot timeout as temporary; profile and speed up the
challenger pregame snapshot without changing frozen models, prediction logic or qualification gates; resolve the 120
unmatched NBA event rows and 175 roster mismatches; investigate sportsbook credit allocation without new spending.
Evidence only: no checklist item is checked off from this report.

Tasks: RP-PAPER-DAILY-GRADE-65 / RP-CHALLENGER-V5-124 (snapshot), RP-GOBLIN-PROBABILITY-129, NBA capture readiness.

## 1. Snapshot profile (`scripts/challenger-pregame-snapshot.cjs`)

The first live snapshot (run 48585964362) was cancelled at 120 minutes; rerun 48621218465 (330-minute limit, stage
timings from #1021) was still running when this was written. Local profile on committed archives (4 vCPU), with
synthetic grades/open rows built from real finals because restricted R2 is not reachable from this container:

| Stage | Cost | Cause |
|---|---|---|
| `finals_as_of` | ~42–52 s per freeze clock × ~46 clocks ≈ 35–40 min | `history()` re-read ~4,000 NBA/NHL archive files with one `git show` each, plus 359 MB of NFL season JSON, on every call |
| per-row `frozen.challengers` | ~64 ms per row (4,000 rows: 255 s) | frozen `opponentFactor` scans the whole market history per row, twice |
| standard training rows (`buildRows`) | 30,435 rows: 119 s | same per-row setup |
| `score_v1` | 4,000 open rows: 486 s | frozen V1 refits ridge models on every historical player-game in the forecast markets |
| `score_v2`–`score_v4` | still running locally after 8+ min | to be added |

Real stage seconds come from the 48621218465 log once it finishes; this table is a local estimate.

### Change 1 (handed to Claude Models): memoize parsed final archives inside `history()`

- NBA/NHL docs are content-addressed at HEAD (file name = sha256, verified on read), so a per-process memo keyed by
  HEAD returns identical docs. NFL season files are cached by name, size and mtime; the per-cutoff season selection
  is unchanged. Docs are read-only in `history()`.
- Equivalence: SHA-256 of the full `history()` output is identical with and without the memo on 5 clocks
  (2026-11-20 14:00Z, 12-01 14:05Z, 12-09 17:00Z, 12-10 14:00Z, 12-10 19:00Z; up to 1,068,237 rows).
- Time: 241 s → 64 s for those 5 calls; later calls take 3–8 s instead of 42–52 s. Expected saving in the snapshot
  (and in `evaluate-model-challengers`, which uses the same loader): about 30 minutes per run.
- No frozen file, model, threshold or gate is touched.

### Next (proposed, not in this PR)

- **Parallel per-row setup and model scoring.** `frozen.challengers` and V1–V4 scoring are independent per model and
  per row; running them in worker threads (4 vCPU runner) without changing the frozen functions would cut the
  remaining CPU time roughly 3×. Needs care with memory (finals ≈ 1M rows per worker; the job allows 12 GB).
- **Deduplicate open rows** read from both 06 and 09 slots and all six lanes before scoring (same offer, same
  `asOf`), which reduces per-row work without changing any prediction.

## 2. NBA identity: 120 event misses and 175 roster conflicts (06:00 board)

Diagnosis runs: main [48628724497](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48628724497),
branch [48629441732](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48629441732) (counts only).

- **120 `identity_event_not_matched`**: all 120 are one game 35 hours ahead (`startHoursAhead {"35":120}`), the same
  game readiness lists as scheduled without identity. NBA identity requires an official NBA schedule match;
  `cdn.nba.com` returns 403 to runners and the preview fallback only lists games once their day's preview is
  published. These rows are next-day offers, which the next morning's capture re-observes with identity, so no
  same-day forecast is lost. Proposed readiness change (automation lane): report such rows as
  `next_day_identity_pending` instead of counting them against the match rate. Not changed here.
- **175 `identity_roster_fields_conflict`** (NHL: 157): every conflict is a position label only (NBA `c→f` 63,
  `sf→g` 59, `sg→f` 18, `pf→c` 11, `pf→g` 5), and in every one the offer lists a jersey while the identity roster
  has none (`offer:yes|roster:no`: NBA 156, NHL 157). The matcher already accepts adjacent labels when both sides
  carry the same exact jersey, but identity rosters dropped the jersey that the ESPN and NHL roster responses
  include.

### Roster jersey repair (moved out of this PR)

Per owner direction (Dec 10, 14:18 PT) NBA roster identity repair belongs to the esports/identity thread. Commits
9a6488e60 (diagnosis jersey counts) and b2c3260e2 (identity rosters keep the listed jersey) were reverted here and
are being merged separately by that thread, which verifies the 175 mismatches by archived-board replay. The 120
future-event rows stay pending until independently verified schedules exist.

## 3. Sportsbook pre-capture credits

From runs 48557992866 (05:35) and 48594660503 (08:35): each slot spent 21 of a 21-credit budget; balance 15,543
after 05:35 and 15,242 after 08:35. The 280 credits between them match the DFS slot allotment exactly, so the
scheduled capture uses its full reservation and the 2,000 reserve holds. Budget = (balance − 2,000 − upcoming DFS
slots × 280) / upcoming slots, so it stays about 21 per slot through month end.

Coverage with 21 credits: one market per event; NBA 9 of 13 events, NHL 11 of 11, NFL 1 of 15. The 09 slot re-buys
the same markets as the 06 slot (1,306 vs 1,321 rows). Options at zero extra spend (quota lane decision; not
changed here):
1. 09 slot prices what 06 did not (remaining events, second market) and uses 06 prices for those already priced.
2. Skip events with no frozen DFS offers on that day's boards.
3. Order markets by frozen-offer count (Goblin-heavy markets first) instead of the fixed list.

## 4. Coordination

- Owner direction (Dec 10, 14:18 PT): Claude Models owns V5, snapshot scoring and snapshot performance. The
  `history()` memo (commit 4dbaaad94) and this profile are handed to Claude Models for integration with #1030; this
  PR is left for that lane to merge, rework or close.
- A second main-branch dispatch of the identity diagnosis ran at 19:34Z (48629738619) from another session.
