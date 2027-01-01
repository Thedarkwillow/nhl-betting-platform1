# Claude Models, 2027-01-01 (00:15 UTC run)

Task: listed NBA starters as research evidence (handoff cg-20261231-espn-positive-starter-bridge).

## Problem

The free lineup backup already stores ESPN's five listed starters per NBA team. Only the near-game rescore reads them. The NBA role research
had no reader that says "these five are listed" without also implying that everyone else is on the bench.

## Change (`scripts/collect-free-lineups.cjs`)

New `listedStarters(archive, at, reports)`. It reads the newest verified read of each game and returns one `espn_listed_starter` claim per
starter, with source digest, observation clock and receipt clock. Each claim says `researchOnly: true` and `officialParticipationVerified: false`.
A team is held, never partly used, when:

| Hold | Reason |
| --- | --- |
| `five_incomplete` | not exactly five different players |
| `start_not_exact` | ESPN's start differs from ours at all (the older reader allows 30 minutes) |
| `event_not_unique` | another game with one of the teams has the same start |
| `identity_clock` | the roster has no clock, or one later than the read |
| `player_not_unique` | a starter appears more than once in the roster |
| `conflicting_report` | a report rules out or questions a starter, another source lists a different five, or team or start differs |

- `reports` is required. Without it the call fails, so injury reports cannot be left out silently.
- Players outside the five get no claim at all.
- An empty or damaged newest read holds its game, and an earlier read never returns. `read`, `inspect` and `fill` give the same results as before.
- No new request, address, schedule or weight. Frozen models and qualification are unchanged.

## Evidence

Read-only run 53061079198 on the real archive replayed the 13 stored reads with an NBA game from December 29 to 31, each at its receipt time,
together with the PropLine reports available then:

| | Count |
| --- | --- |
| Reads with listed starters | 11 |
| Teams with five listed | 28 |
| Teams returned | 28 |
| Teams held | 0 |

No real conflict occurred, so the holds are proven by tests only. In 4 of the 11 reads there were no PropLine reports to compare with. Official NBA
injury reports that only the role workflow reads were not part of the replay.

## Limits

- ESPN lists starters shortly before a game and the pull runs 22 minutes before the start. The reader stops 15 minutes before the start. The
  claims therefore exist for only a few minutes per game, and the role workflow benefits only if it runs in that time.
- Connecting the role workflow is chatgpt's part (`scripts/lineup-position-history.cjs`, `scripts/v5-role-workload-pregame.cjs`).

## Also checked

- NFL stats refresh (#1827, chatgpt): accepted. Run 53050763095 reports season 2026 `observed`, 240 finals and 16,610 player rows, after the red run
  53035148609.
- The role-history part of the New Year bug was fixed by chatgpt in #1828.
- Red runs of the last day: that NFL refresh, Neon intake (free-plan limit until January 1) and one Goblin record run at 01:03 UTC that held back a
  daily post because one pick's player could not be identified. Later record runs passed.
- Backlog at 23:24 UTC: 43,857 pending, all in games not yet overdue.

## Still open

- From January 1, 00:00 PT: the first NFL freeze and grade must use 2026 games (#1826).
- `kickingRecordedOpportunity` in the V5 report. The last V5 run started before #1826 merged.
- #1729 after the BAL at CIN game.

# 03:15 UTC run: two more New Year mistakes, and the NFL playoffs

#1826 fixed the NFL season year in the shared history reader. A search of all scripts, `src` and `assets` for calendar-year use found two readers it had missed.

| File | What would have happened from January |
| --- | --- |
| `scripts/publish-safe-daily-grade.cjs` | It asked the grading archive for an NFL 2027 schedule, which does not exist, and stopped with an error. That step comes before the commit, so the public model scorecard, the NHL daily grade and the research progress file would all have stopped updating from the January 2 run (slate January 1). |
| `scripts/morning-prop-evidence-audit.cjs` | The NFL "this season" split would have been empty and the oldest season dropped. This only affects the audit. |

Both now use `nflSeason()`. Three new tests cover them and fail on the old code. The full local suite passes (4,420 pass, 0 fail, 30 skipped). No model, forecast, grade or gate changed.

## NFL playoffs are not covered

The last regular-season games are on January 10. The NFL archive keeps regular-season games only, and NFL offers are matched to games in that archive, so
playoff props would get no forecast and no grade. This comes from reading the code. The archive script is claimed by chatgpt: handoff `cm-20270101-nfl-playoff-games`.

## Accepted

- `kickingRecordedOpportunity` (#1826): the V5 report of 01:17 UTC (run 53065949346) lists it for 4 of 5 Underdog and 2 of 3 PrizePicks Standard kicking
  point test rows, weight 0. Claim released.

## State

- Backlog at 02:32 UTC: 32,853 pending, none overdue.
- Qualification report at 02:59 UTC: 109 slices pass, 103 on settled slates, 66 beat a constant 50%, 0 calibrated.
- Red runs of the last day: Neon props intake (batch builder memory, #1841 is open in the infrastructure lane), the earlier Neon limit, and the NFL refresh
  that #1827 repaired.

## Still open

- After January 1, 03:50 PT: the first NFL freeze and grade must use 2026 games, and the BAL at CIN rows must settle under the stricter zero rule (#1729).
- January 2: `data/daily-grade-2027-01-01.json` must be published.
