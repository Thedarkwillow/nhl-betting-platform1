# Same-evening grading (2026-12-13, Claude Models lane)

Owner request: grade props sooner than the next morning.

## Finding
- The NBA/NHL finals recovery (`scripts/independent-traditional-history-recovery.cjs`, run at 02/12/16/20/23 PT) only fetched the previous Pacific day.
- Every `grade-intraday` pass therefore found no finals for that day's freezes. Run 49082306106 (Dec 12, 23:35 PT): 15,415 rows, 0 resolved, all `noFinalForEvent` (NFL 9,070, NHL 4,839, NBA 1,506). Runs 49150247463 and 49159825078 on Dec 13 showed the same.
- GitHub fired the daily `grade` crons far from their slots: `50 11` at 03:22 UTC and `50 19` at 08:13 UTC. Together with the 01 PT dispatcher grade, both Dec 13 daily assessments (primary and recovery) were written before the 02 PT finals pass. Yesterday's late games then had to wait for the next day's primary.

## Change
- At 12 PT and later, the recovery also tries today's Pacific date for the active season. It archives only verified finals: NHL games with `gameState` OFF (official; FINAL is skipped), and NBA games that are ESPN STATUS_FINAL with an nba.com final box. A day with unfinished games stays incomplete and is retried after 2 hours, using the existing rule.
- `grade-intraday` covers today's and yesterday's freezes, so the 02 PT finals pass grades late games at once.
- Grading triggers are unchanged. The existing `workflow_run` chain and finals-ingestion watchdog already run `grade-intraday` after each finals pass, and the publisher after each grading run.
- Unchanged: frozen forecasts, calibration fits (intraday never fits), daily primary/recovery assessments and qualification gates. Readers deduplicate by offer key and keep the first resolved grade, so nothing settles twice (tested).

## Not covered
- NFL finals come from nflverse data that updates overnight, so NFL still grades the next day.
- The dispatcher's 01 PT `grade` hour (`scheduler/nhl-board-dispatcher`, an Infrastructure claim) still writes the daily primary before the 02 PT finals pass. With this change, intraday covers those rows.

## Acceptance (pending)
Tonight's 16/20/23 PT intraday assessments resolve NBA/NHL rows for games already final.

## First evening pass (16:20 PT, run 49184314985) and follow-up
- The recovery tried 2026-12-13 first. NHL archived 1 official (OFF) game of 4, and the day stays incomplete for retry. NBA found 2 ESPN finals, but both were refused as `nba_box_unverified`.
- Grade-intraday run 49185211613 (16:31 PT, freezeDates Dec 13 + Dec 12) resolved 17,501 of 26,993 rows. Today's NBA rows (1,039) stayed pending.
- Cause of the NBA refusal: `finalHistory` only accepts a box score once its Eastern game date has passed. Follow-up: the same-evening pass may accept an official final (gameStatus 3, ESPN STATUS_FINAL) on its own date, but no sooner than 3 hours after tip. The default path is unchanged.

## Acceptance (verified 2026-12-14 PT)
- Run 49211555342 (20:20 PT Dec 13) archived 5 same-day NBA finals and 3 NHL finals. Run 49234320025 (23:20 PT) archived the last NBA game, and both days closed complete.
- Intraday grading of the Dec 13 slate, as resolved rows of 26,993:
  - 16:31 PT: 17,501
  - 20:23 PT: 21,353
  - 20:41 PT: 23,032. NHL had 0 rows without a final and NBA had 158.
  - 23:06 PT: 24,440
- Before this change every evening pass resolved 0. Rows still pending are mostly NFL markets without a final and player-market gaps, which the pending-backlog work tracks.
