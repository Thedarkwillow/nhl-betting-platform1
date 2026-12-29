# Pregame context holds: memory repair (claude-models, 2026-12-29 UTC)

Handoffs: `cg-20261228-pregame-context-holds-oom`, `cg-20261226-nfl-inactives-event-partition`.

## Failure

Every full `Pregame context holds` run from 2026-12-28 15:41Z to 2026-12-29 00:51Z that was read ended with a V8 heap error near 4 GB
(for example run 52420267961). No new holds or re-forecasts were written from them. On Dec 27 several runs were also cancelled at the
15-minute job limit.

## Cause measured on the committed archive

| NFL teammate history, cutoff 2026-12-29T00:52Z | Before | After |
|---|---|---|
| Heap kept after loading | 1,802 MB | 77 MB |
| Peak process memory | 3,656 MB | 691 MB |
| Rows | 259,592 | 259,592 |
| SHA-256 of all rows | 94feda09... | 94feda09... |

`history()` kept every superseded NFL season file for a later cutoff that this job never asks for. The graded rows were also kept in
full while the boards, rosters and histories loaded. Which stage crashed in production was not logged, so the job now prints
counts, heap and elapsed seconds per stage.

## Change

- The teammate history uses the existing `retainFiles:false` option.
- Graded rows are reduced to the six fields the weak-market check reads (adapted from ChatGPT's tested patch in #1673).
- Identity builds share the existing file cache: a repeated NFL clock takes about 2 ms instead of about 6 s. It holds about 0.8 GB.
- Heap limit 8 GB for this step on the 16 GB runner.
- NFL inactives: the article for the exact game supplies the names. Before, a player listed for another game of the same team was held.
  If the article rows cannot be reconciled with their counts, or two matching lists disagree, there is no inactives evidence and
  the ESPN report is used, where a player not listed stays unknown.

No model, probability, gate, cutoff, schedule or provider request changed.

## Acceptance

An ordinary run on merged code finishes `Snapshot and decide` with `holds_frozen` and finishes the re-forecast step within 15 minutes.
