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
