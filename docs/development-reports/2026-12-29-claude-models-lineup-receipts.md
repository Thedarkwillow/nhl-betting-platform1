# Claude Models, 2026-12-29 (06:15 UTC run)

Tasks: RP-LIVE-LINEUPS-01 / RP-FULL-CONTEXT-MODEL-78 (handoff cg-20261228-free-lineup-immutable-bridge) and RP-PAPER-DAILY-GRADE-65.

## Free lineup backup: retained source bytes and a real receipt

The backup lineup reads kept only the parsed rows, and the reader used the observation time as the retained time. Now:

- each response body (at most 8 MB) is stored unchanged under its SHA-256, then the read, then a receipt. `retainedAt` is the clock after all of them were read back;
- each read keeps the exact independent event, teams, roster and identity proofs its rows were matched against;
- the reader checks the receipt, clocks, digests, sizes and source addresses, and derives every row again from the retained bytes. Any difference holds the read;
- only the newest read of a game counts. If it is empty, unreceipted or damaged, that game has no free lineup. If a read cannot be parsed at all, the free archive is not used for that clock;
- an ESPN-confirmed goalie whom the team filed as a scratch, or left out of a complete 20-player list, is a conflict: neither claim about that player is used.

No new provider request, address or schedule. Frozen models, weights and qualification rules are unchanged.

### Contract for other readers

`require("./collect-free-lineups.cjs").inspect(archive, at)` returns `{rows, games, diagnostics}`; `read` returns only the rows.

- `games[]`: `sport, eventId, startAt, status, retainedAt`. Status is `verified`, `empty`, or a hold reason (`receipt_missing`, `receipt_after_clock`, `receipt_invalid`, `payload_invalid`, `clock_invalid`, `sources_invalid`, `source_digest`, `source_identity`, `rows_not_reproduced`, `source_unreadable`).
- `rows[]`: `sport, eventId, startAt, team, playerId, kind, role, providerStatus, sourceKind, sourceId, sourceDigest, observedAt, retainedAt, digest, source: "free", officialParticipationVerified: false`, and `partial` for a scratch filed before the full list.
- `sourceKind` separates `espn_scoreboard` (goalies) and `espn_event_roster` (NBA fives) from `nhl_game_feed`. None is proof of participation.

Archive keys: `morning/free-lineups-v2/<date>/<i>.json`, `<i>.receipt.json` and `sources/<sha256>.json`. Version 1 reads are no longer used; they expired after 75 minutes anyway.

## NHL grade file

The private NHL grade file is 78.6 MB without whitespace and grows with each game day. GitHub refuses files over 100 MB. Over 95 MB the grading job now saves the whole file compressed (`nhl-latest.json.gz`, checked against its source) beside the older plain copy, and the public ranking refresh reads the compressed one. Before this, the job would have ended red and lost that day's grades. Readers inside the private repository were not checked; none of the public workflows' other steps read the saved file.

## Verified this run

- #1702 accepted: run 52452571128 voided 2 rows (`not_on_game_day_roster_no_snap`). The 05:59 UTC backlog has 6,594 rows, all future games, none overdue.
- #1692 accepted: qualification reports published at 03:37 and 05:38 UTC, and NHL grading run 52429011556 is green.
- #1690 accepted for memory: context-hold runs 52426399617 to 52436298728 are green. Its NFL inactives part needs a game day.

## Acceptance

- [ ] A live near-game pull on merged code logs `backup.status` `archived` with `sources` above 0, and its rescore uses the rows (`lineup.source.freeRows` above 0 when a lineup was filed).
- [ ] NHL grading and the public ranking refresh stay green on merged code. The compressed path is proven only by a local test until the file passes 95 MB.
