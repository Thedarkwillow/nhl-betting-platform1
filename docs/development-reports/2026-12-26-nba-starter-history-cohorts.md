# NBA starter-history bounded archive cohort recovery — 2026-12-26

## Actual production evidence

Ordinary fresh-watchlist evaluation [51969901606, job 160682178184](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51969901606/job/160682178184) (07:47–07:54 Pacific) showed 5,323 exact NBA offer identities, 5,030 with prior historical minutes, 186 historical role rows including 177 archived explicit starter-team rows, and 22/29 requested starter-index teams verified (7 missing, 0 invalid, 0 failed reads). There were 18,686 starter and 5,851 bench sample associations across offers (not distinct player-games). Zero offers had adequate historical starter/bench support; there were zero verified current expected teams/players and zero projected minutes. 155 injury-conditioned research scores, 136 changed, do not certify active participation or qualification. NBA and NHL exact current sportsbook matches and verified fits were both zero.

The prior bounded history union reads up to three independently verified profile packets per team. Code inspection found the archive-only producer always reads the same most recent 60 exact eligible games for an unchanged scope, so repeated hourly packets can add no complementary starter game history even if older retained finals are available. This is a proven selection limitation, not proof that it explains every missing support sample.

## Scoped change

Use existing archive-only NBA claim and 45-day eligible retained scope to rotate up to three nonoverlapping (for an unchanged distinct game pool) 60-game cohorts by UTC hour. A short pool selects only available bands, duplicates do not consume cohort positions, and the cap/protected-window exit remain unchanged. The recent phase retains normal foul rates. Older phases publish only explicit starter evidence; they must not replace the recent foul-rate index with less-recent rates. All near-game and mixed-priority scans retain their original recent-first behavior. No additional provider requests, quota, hourly claim, schedules, source rights, current lineup inference, or qualification changes.

Tradeoff: archive-only phases selecting older history do not refresh foul rates in that hour; the recent phase and near-game paths remain unchanged and the existing 24-hour reader freshness is preserved. Actual availability of complementary older evidence and enough starter and bench appearances is not established yet.

## Verification

Red regression observed the second archive-only hour re-read identical five latest retained games. Green fixture: three bounded five-game scans retained 15 distinct verified games, two separate starter indexes each hour, older phases emitted no foul indexes, the three-profile union contained seven explicit starters and eight bench observations for the fixture player, and the most recent foul-rate index was unchanged. Default near-game scan still reads the newest five; a three-game pool respects its two-game cap, protected execution reads nothing, and the wrapper passes archive-only rotation only under its existing hourly claim. All 26 targeted tests passed (fixture/local, not live).

Production acceptance remains open: inspect ordinary postmerge archive-only actual offset/candidates, verified starter indexes and subsequent exact live per-market role sample support, unchanged recent foul-rate index, clock bounds, expected lineup/minutes, and independent validation. No frozen score or model-gate edits; no claims of improved accuracy or complete context until verified.
