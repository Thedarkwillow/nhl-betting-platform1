# Prior-season opponent and role history

These additions produce historical inputs only. They use free public sources with aggregate evidence on GitHub, not live partner board calls. Row files must stay outside the repo and are not uploaded. Both commands write an actual collection clock and exclusive local files. See [the shared matchup contract](COMPATIBLE_OPPONENT_HISTORY.md) for using them with a separately verified research target.

- NBA 2025–26 regular season. The collectors pin five SportsDataverse files by repository commit and SHA-256. NBA and ESPN player and game crosswalks must be unambiguous. NBA and ESPN boxes and the league schedule must agree on teams, game date, final scores and the stat being recorded. The historic clock comes from the ESPN game timestamp. Defense vs. position uses only starters with matching G/F/C labels on both sources. This is position by appearance, not five-position tracking, opponent defensive assignments, or verified game-day roles. Stat-matched bench appearances can count toward head-to-head, never positional defense by inference. Both sources must agree on each constituent stat before a combination is emitted.
- NHL 2024–25 or 2025–26 regular season, one to four exact pairs per run. Both official club schedules must agree on the exact game, start and home/away clubs. Each metric is matched across Gamecenter and the relevant NHL skater report. Exact historical abbreviations are required. No alias guesses and no substitutions for missing head-to-head. Goalie markets are outside this skater-position scope.

```sh
python3 -m pip install pyarrow==26.0.1
python3 scripts/backfill-nba-opponent-history.py --output /absolute/outside/nba-prior.json
python3 scripts/backfill-nhl-prior-matchups.py --pair CBJ:NJD --output /absolute/outside/nhl-prior.json
python3 scripts/report-compatible-opponent-history.py /absolute/outside/nhl-prior.json /absolute/outside/nhl-roles.json
```

Use the shared scorer's verified exact player, opponent, game, market and period, plus a separate timestamped current role before producing a research input. There is no claim of qualified predictions, no paid use, and no changes to frozen forecasts.
