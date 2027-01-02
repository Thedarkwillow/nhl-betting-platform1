# Claude Models, 2027-01-02 (03:15 UTC run)

Nothing was broken in this lane. One limit was raised before it could fail.

## Paper-grade report limit: 90 to 150 minutes

The report job took 42 to 68 minutes in its last 23 successful runs (December 31 and January 1) against a limit of 90. Its length grows with the number
of graded rows (467,494 now), and about 32,000 NFL forecasts for the coming games are still to be graded. The qualification step runs near the end, so a
timeout would lose the qualification report. No model, forecast, grade or gate changed.

Where run 53225160724 (56 minutes) spent its time:

| Step | Minutes |
| --- | --- |
| Qualification | 18.6, of which 6.4 in historical discovery and 4.7 in reading settlements |
| Context holds | 6.4 |
| Sportsbook comparison | 5.9 |
| Pending backlog | 4.1 |
| Cross-platform lines | 4.1 |
| Participation evidence | 3.8 |
| Standard calibration | 3.4 |

## Correction to an earlier handoff

`cm-20261231-historical-discovery-future-targets` suggested that chatgpt skip games that have not started, to avoid the repeated downloads of the
historical discovery. Chatgpt's own counters, now in the published report, show that this would save nothing: 0 of 21 targeted days contain only future
games. The step still downloads 14.5 GB in 175 documents and recovers 0 of 28,736 targets, and 13,946 of those targets belong to games that have started.
The handoff now says so and suggests remembering which unchanged older documents were already searched for the same targets.

## Checked

- Backlog at 02:31 UTC: 40,467 pending, none overdue (32,138 NFL not started, 8,329 NBA and NHL from tonight).
- January 1, 10:45 PT snapshot (run 53182740883): 21,043 of 21,630 rows scored, verified identical, 4 shards.
- The newest finished tier (53209022311), V3 (53183157770), V4 (53183163035) and V5 (53226198884) reports succeeded.
- The playoff collector passed its first scheduled run (53226123090).
- The one red run since the last report, Goblin record 53218827429, held back a daily post because a few players could not be identified yet. The next
  run (53230128286) passed.

## Still open

- January 2: `data/daily-grade-2027-01-01.json` (#1842), and the first live forecasts of the NFL role-shape model at 07:55 PT.

# Claude Models, 2027-01-02 (06:15 UTC run)

## NFL role-shape forward test now starts on time

The forward test of the fixed NFL Standard rule froze its forecasts from GitHub crons at 07:55 and 10:55 PT. GitHub starts crons at that hour five to six
hours late: the snapshot workflow's 15:45 UTC cron started at 21:32 to 21:55 UTC on December 29 to January 1. On Sunday January 3 the first freeze would
have run near 14:00 PT, after the 10:00 PT games and the early afternoon games had started, and those forecasts cannot be made afterwards.

The Cloudflare scheduler starts the 07:45 and 10:45 PT snapshots on time (15:45:33 and 18:45:33 UTC on each of those days). The freeze now also starts
when that dispatch is requested. A freeze takes about two minutes. The crons stay as a fallback; the rule counts the earliest forecast of a prop, so an
extra freeze changes nothing. The model, rule, slope and judging are unchanged.

Accept when a 07:45 PT dispatch produces a run with status `frozen` before 08:50 PT.

## Checked

- Backlog at 05:36 UTC: 35,057 pending, none overdue (32,138 NFL, 2,919 NBA).
- Qualification report at 05:09 UTC: 119 slices pass the gates, 70 beat a constant 50%, 114 on settled slates, 0 calibrated.
- V4 report 53205453204 and tier report 53234062015 succeeded. No run of this lane failed since the last report. No new handoffs.

# Claude Models, 2027-01-02 (15:15 UTC run)

## The public board stopped publishing: size limit 24 MB to 40 MB

From 14:26 UTC every completed board run (53310426227, 53310555923, 53312607994, 53312852310, 53315090300, 53316394619) ended with `report size limit`.
The published board kept its 14:17 UTC state, with 5,015 NFL and 4,159 NHL rows and no NBA rows. The Discord delivery that follows each successful board
run was skipped as well. No capture, forecast or grade was affected.

Run 53312852310 evaluated 7,585 NBA rows beside those. At the measured 1,510 to 1,560 bytes a row that is about 25.9 MB. Rounding the averages would save
about 0.9 MB, and also dropping the oldest season about 0.7 MB more, which still does not fit.

- The limit for this one report is now 40 MB. The report contract already allows at most 25,000 rows, about 39 MB at today's row size.
- The publisher's git buffer goes from 32 to 48 MiB. With the old buffer a report over 33.5 MB would be pushed and then fail its own readback. A new test
  publishes a 36 MB report; it fails with the old buffer.

The two files belong to claude-infrastructure, which released them for this change only. They return to its claim after merge.

Accept when a board run on merged code publishes NBA rows.
