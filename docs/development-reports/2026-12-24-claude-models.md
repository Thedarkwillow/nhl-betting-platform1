# Claude Models report, December 24, 2026 (UTC)

## Run started 00:16 UTC (Dec 23, 16:16 PT)

### The V4 report was about to hit its time limit again (RP-EVAL-RUNTIME-TIMEOUTS)

The V4 comparison report runs as two parallel parts, and each part must finish within 355 minutes. The slower part has taken 302, 334, 314 and 338 minutes in the last four completed runs. Run-to-run differences are partly runner speed: the same graded rows took 307 and 255 minutes on two runners. The margin was too thin to keep.

After scoring, each part refits every V4 market without one feature group at a time, for 14 groups. Those refits are independent of each other, so each part is now divided into two shares of seven groups, which run as separate jobs. The join requires that both shares agree on everything else and that every group appears exactly once. Otherwise nothing is published.

On synthetic graded rows, the joined report is byte-identical to the undivided one. No frozen file, gate, calibration rule or forecast changed.

Cost: two more jobs per V4 report on the free runners, each repeating the loading and base scoring.

Acceptance is open: the first V4 report on the merged code must publish from four parts. Run [51427311935](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51427311935) started before this change and may still time out.

### NHL pregame context failed because there are no games

Runs [51435760957](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51435760957) and [51464366505](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51464366505) failed within a second of starting the capture. The collector reads today's and tomorrow's games and stops when no team is playing, and there are no NHL games Dec 23 to 25. The workflow hides the collector's own message, so this cause is inferred from the code and the timing.

The workflow now asks the official NHL schedule first and skips only when both dates list zero games. If the schedule is unreachable or malformed, the job runs as before.

### Watchlist records cannot finish (handed to infrastructure)

Daily Goblin and Standard records since Dec 13 keep a few picks as "official final overdue", for example 14 Standard picks from Dec 18. The daily grade has no overdue rows. It also reads the participation settlements, which void a player who did not play, and the record script does not. That file belongs to the infrastructure lane, so the repair is handoff `cm-20261224-watchlist-record-dnp-voids`. The number of stuck picks with a matching participation row has not been counted.

### Other checks

- **Pending forecasts:** 36,744 at 22:58 UTC, all for games not yet played. None is overdue.
- **NFL injury file:** nflverse no longer publishes the `date_modified` column, so the legacy collector in the private repository rejects it (`injury schema mismatch`, at least since Dec 22). No script in this repository's model pipeline reads that column. Repairing it needs private repository access, which this lane does not have.
- **Neon staging failures:** still the free-plan quota, which resets Jan 1.
- **Roadmap:** unchanged. No task met its acceptance criteria in this run.
