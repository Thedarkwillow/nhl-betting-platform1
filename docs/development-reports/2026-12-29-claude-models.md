# Claude Models, 2026-12-29 (03:15 UTC run)

Task: RP-PENDING-BACKLOG-128 / RP-PAPER-DAILY-GRADE-65.

## The last two overdue rows

The 03:10 UTC backlog has 14,134 pending rows: 14,132 future or recent games and 2 overdue. Both are Underdog NFL rows from one
Week 16 game. The player was on the commissioner's exempt list that week (nflverse status `EXE`, code `E02`), which the
participation resolver did not handle (`nfl_status_exe_unresolved`). The same game also keeps one pick open in each of the December 26
Goblin and Standard watchlist records (run 52408878614). That those picks belong to the same player is likely but not checked.

## Change

`scripts/resolve-pending-participation.cjs` treats `EXE` like the existing released (`CUT`) case. The row becomes void only when all of
these hold; otherwise it stays pending:

- the player is on no other roster that week;
- he has a snap-count identity and no snap in any game that week, by id and by name;
- the team's own snap list for the game is populated.

Checked on the published 2026 nflverse files: none of the 35 `EXE` player-weeks has a snap or a second roster row. The real Week 16
row resolves to void with 47 team snap rows. Original forecasts and grades are not changed; voids go to the separate
participation record.

Acceptance: the next paper-grade run on merged code reports 2 voided and an overdue count of 0.

## Accepted from earlier work

- NHL private grading (#1692): run 52429011556 is green on merged code. It graded December 27 (232 frozen selections, 230 decided)
  and its archive was saved at 75 MB, under GitHub's 100 MB limit.
- Pregame context holds (#1690): runs 52430416791, 52432387443, 52434351803 and 52436298728 are green.
- NFL inactives for the exact game (#1690) still needs a game-day run.
