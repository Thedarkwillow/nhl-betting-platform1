# December 21 calibration backup review

Counts-only review; no captures, new schedule, provider usage, manual replay, raw rows, frozen changes, or qualification changes.

## Current evidence

- The genuine scheduled [50906160759](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50906160759/job/157138786907) created 13:43 Pacific and completed 13:54 Pacific. Receipt said `not_in_authorized_capture_window`, slot null, empty results and zero paid credits. Green conclusion is not a 06:19 or 09:19 schedule readback. Existing archive wakes and manual runs are separately labeled.
- Open #1276 exact head c81266adf2871a45ec337315756dd0d9ba0169d3. Replayed its exported calibrationTick in a local isolated fixture with mock public GitHub metadata (2026-12-21 06:25 PT): an active native schedule and active archive wake each incorrectly POST another freeze; a completed ordinary grade dispatch suppresses backup; a completed native schedule with success suppresses backup without a verified archive receipt. No actual dispatch occurred in these tests.
- Current main checks existing receipt presence in makeFreeze before reading its digest, frame, source/clock and counts. Presence alone is not verified readback. Native scheduled successes and backup successes require independently verified nonempty pregame readback, separately by sport, platform, lane and market; position/shot-zone context is separate.

## Repair acceptance still open

Coordinate #1276 plus the exact shared script/test paths in #1028/#579/#576 before code changes. Preserve original native crons and existing dispatcher ticks (no extra schedule); select archive-only backup in exact date/slot with bounded attempts and no possibly active competing job. Do not treat historical manual grade or any generic green conclusion as evidence. Require a specific verified readback marker bound to actual slot and digest, including already-present frame validation; an incomplete/empty/late source remains distinct. Use current main and existing immutable receipt contract; no frozen changes. Regression cases for native/wake active or queued, grade vs freeze, empty/late successful workflow, invalid/delayed external parameters, duplicate guard, DST and protection edges. Genuine subsequent native/backup runs must separately confirm nonempty counts before any roadmap acceptance.
