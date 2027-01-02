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
