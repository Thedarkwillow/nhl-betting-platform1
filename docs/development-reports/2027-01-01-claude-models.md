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

# 06:15 UTC run: claims checked against production, no code change

Nothing was broken in this lane. Seven finished claims had waited for production evidence; it now exists and they are released.

| Claim | Evidence |
| --- | --- |
| NFL weather venues | Runs 52739299662 and 52955359129: packet verified, 0 unmapped venues |
| NHL pregame context after the break | Runs 53058387744 and 53073529555 captured again |
| PrizePicks NHL capture after the break | 2,251 and 2,603 rows on December 31. The no-games skip was never exercised in production |
| History validation runtime | Accepted December 24; January 1 runs take 11 to 27 minutes |
| V5 live context | Snapshot 52993270611, 16,334 rows: position opportunity defense on 14,523, shared injury decision on 12,645, Underdog layer on 220. The new factor stays at weight 0 (at most 71 training rows) |
| Free lineup backup | Run 53055896963 at 00:38 UTC: 4 NBA and 2 NHL teams confirmed, 640 rows rescored |
| NFL inactives for the exact game | BAL at CIN, runs 53059690992 to 53066720132: one article, both teams, 14 names |

## State

- Backlog at 05:46 UTC: 27,565 pending, none overdue.
- Red runs of the last day: one NFL history run lost its connection to GitHub (53087701096; 53089748446 passed 20 minutes later). The Neon props
  intake passed twice (53085236426, 53095431138) after #1841 and #1843.
- Most cancelled runs are waiting copies that a newer request replaced. Early-line scoring finishes in 35 to 47 minutes.
- The paper-grade report job took 46 minutes in run 53072371393 and 61 in 53089122414. Its limit is 90.

## Still open

- After January 1, 03:50 PT: the first NFL freeze and grade must use 2026 games, and the BAL at CIN rows must settle (#1826, #1729).
- January 2: `data/daily-grade-2027-01-01.json` must be published.
- NFL playoffs: `cm-20270101-nfl-playoff-games` waits for chatgpt. First playoff games follow January 10.

# 12:15 UTC run: a lost upload cost a whole Goblin report

Goblin and alternate-line report run 53096194536 published nothing. All scoring finished, but one of its seven scoring jobs (Underdog alternates,
development) lost its connection while GitHub finalized the upload (`FinalizeArtifact: ECONNRESET`). The report job needs every part, so 66 minutes of
scoring in that job and the work of the other six were lost.

- Every scored part of the tier, V3 and V4 reports now retries its upload once, under a second name.
- The report job uses the second copy only where the first is missing, so a part is never counted twice. The merge still rejects missing or duplicate parts.
- No model, forecast, grade or gate changed. Three new tests cover the retry, including the step that keeps one copy.
- The last good report is run 53076719911 (06:06 UTC). The next one starts when V5 report 53133574554 ends, so nothing was rerun by hand.

## January 1 checks

- NFL season year (#1826), grade half accepted: the January 1 grades (runs 53118557576 and 53125892985) matched 709 BAL at CIN rows to 2026 results.
  Early-line run 53131951700 also froze NFL forecasts on January 1. The 06:00 PT freeze comes after this run.
- BAL at CIN (#1729): 64 receiving rows are left, all for players without a stat line in the final. They wait for the nflverse snap data.
- Backlog at 10:54 UTC: 23,268 pending, of which 23,204 are games that have not started.
- The paper-grade report job took 59 of 90 minutes in run 53126143656. The historical discovery step used almost 7 of them (chatgpt's path, handoff
  `cm-20261231-historical-discovery-future-targets`).

## Still open

- The next tier, V3 and V4 reports must publish on the new code.
- The January 1, 06:00 PT NFL freeze, the 64 BAL at CIN rows, and `data/daily-grade-2027-01-01.json` on January 2.
- NFL playoffs: `cm-20270101-nfl-playoff-games` still waits for chatgpt.

# 18:15 UTC run: NFL playoff games

The NFL archive keeps regular-season games only. From the first playoff board (about January 12) no NFL offer would have found its game, so there
would have been no forecasts and no grades. This run closes that gap without touching the regular-season collector.

- `scripts/nfl-postseason-history.py` archives playoff games (wild card to Super Bowl) in a separate folder with the same identity, clock and
  regression checks. It runs four times a day in January and February, outside the capture windows, from free nflverse data.
- The shared reader joins those games to their season, so offer matching, forecasts and grading all see them. Neither team gets a home field in the Super Bowl.
- Playoff forecasts are evaluated apart, as the master instructions require. They never enter the V2 to V5 splits, the V5 layer fits, the tier report or a
  regular-season qualification slice. The qualification report shows them in their own `postseason` section, with no gate.

Check on last season's real playoffs: 13 of 13 games archived, 878 player rows, 3,226 results read, and all 67,120 regular-season results unchanged.
The 2026 run reports `no_playoff_games_published`, as expected before the bracket is set.

The kickoff weather collector now accepts playoff games too.

Not covered yet (pending task `cm-nfl-playoff-context`): past starters, injury and active-list sources, and longest-play, defensive and fantasy
results still accept regular-season games only.

## Other checks

- NFL season year (#1826) accepted: the January 1, 06:00 PT freeze (run 53154052749) holds 417 PrizePicks and 389 Underdog NFL Standard rows.
- BAL at CIN (#1729): the last 64 rows settled. Backlog at 17:21 UTC: 23,204, none overdue.
- The 07:45 PT snapshot (run 53160846795) scored 12,158 of 12,158 rows, verified identical.
- Still open: the tier, V3 and V4 reports on #1847 code are running, and `data/daily-grade-2027-01-01.json` is due on January 2.

# 21:15 UTC run: playoff results for longest-play, defensive and fantasy markets

Playoff games were already archived for the main markets (#1848). Longest play, first-quarter yards, tackles, sacks, interceptions and PrizePicks fantasy
score come from two other collectors, which still dropped every playoff game.

- Both collectors now also process the playoff archive and save to their own `postseason` folder. The regular-season files stay as they were.
- The readers check each playoff result against the playoff archive, and refuse a document that sits in the wrong folder.
- Playoff weeks never write a position file, because readers take the newest one as the whole season.
- The rushing game-script collector counts finished playoff games among a team's last eight.

Check on last season's real playoffs: 13 of 13 games, 3,210 results in 13 markets. All 66,144 regular-season results of 2025 are unchanged.

Injuries need no change: the context holds read ESPN's league-wide report and any NFL.com inactives article, with no week filter. The separate NFL.com
weekly report collector stops after week 18, since playoff articles have no fixed address; only audits read it.

Handed to chatgpt (`cm-20270101-nfl-playoff-role-context`): past starters, position snap counts, and the playoff split in the history validation.

## Other checks

- #1847 accepted: the tier (53143781674), V3 (53160366204) and V4 (53182271472) reports published on the new code.
- The playoff collector passed on main (run 53184608329).
- Backlog at 20:22 UTC: 23,204, all games that have not started. 121 slices pass the gates, 72 beat 50%, 0 are calibrated.
- Still open: `data/daily-grade-2027-01-01.json` on January 2 (#1842).
