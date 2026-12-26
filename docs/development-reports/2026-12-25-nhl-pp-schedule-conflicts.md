# December 25 PT — NHL retained schedule identity reconciliation

Task RP-CHALLENGER-V5-124 / RP-FULL-CONTEXT-MODEL-78; existing ChatGPT historical PP source claim extended to the schedule reader and focused regression. No acquisition budget change, no schedule change, no change to game final or publication qualification.

## Actual production evidence (separate from the fixtures)

[Ordinary role run 51901913313](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51901913313), December 25 21:21 PT, retained 11 of 24 inspected historical PP candidates; 13 had no retained evidence, zero new verified PP receipts and zero provider calls. Historical shot audit read back 152 games, 150 complete, and retained 563 player-team and 31 defense profiles. This does not establish an actual schedule collision. #1603 subsequently merged after six applicable hosted workflows passed; actual expanded historical preparation remains to be verified.

[Production NFL native history run 51910538293](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51910538293) at 22:44 PT returned 228 final games and 15,576 player-game rows for 2026; this is source coverage, not confirmation of any of the 6,848 overdue NFL original offers in the 21:48 PT backlog. [Ordinary Discord run 51910787820](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51910787820) returned zero current eligible Goblins at 22:46 PT, valid NBA/NHL source scopes and unavailable NFL scope. No qualified recommendations claimed. Existing PropLine UTC-day hold is not reset.

## Reproduced code defects and repair

The schedule reader compared timestamps as strings and only checked conflicting start clocks across retained anchors. A same-event conflicting team pair could survive when it shared the retained clock, including a conflicting team pair excluded by the upcoming club filter. A within-document duplicate conflict could disappear before cross-anchor reconciliation, letting another anchor resurrect the ID. Three new synthetic tests reproduced these behaviors before the change; the differing-instant control already passed.

Use equal parsed instants and the existing canonical sorted team pair; preserve the first actual receipt/digest for matching observations. Keep null conflict markers from every eligible retained schedule anchor through the global identity reconciliation, and only then filter by current clubs and the existing 45-day final scope. Never resurrect conflicts. Existing digest, source-clock, final-state, event identity, lookahead, fetch cap, immutable receipt and independent Event Summary/box/landing player/TOI/stat acceptance checks remain unchanged.

4/4 new tests and 18/18 combined local tests passed on exact current main (including the prior PP suite). These are fixtures, not new live data or qualification. Ordinary postmerge evidence remains required; roadmap stays open.
