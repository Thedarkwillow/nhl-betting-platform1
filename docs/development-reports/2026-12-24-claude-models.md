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

## Run started 03:15 UTC (Dec 23, 19:15 PT)

### Forecast jobs spent much of their time on numbers nobody read

New props took about three hours from dispatch to frozen forecast in run [51463545244](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51463545244). Part of that was waiting for a runner. Of the rest, each of the four model jobs spent 865 to 1,375 seconds preparing training rows.

For every past Standard row, that step also computed about ten comparison forecasts (matchup, workload, rest and so on), scanning the market's whole history twice per row. The models never read them: they use only the row's grade, time and outcome. The same rows then triggered another full scan each for the opponent factor, although every offer on a board shares one value per opponent.

Early-line, pregame snapshot and Goblin/Demon tier jobs now leave out the unused forecasts and compute each opponent factor once. The snapshot's main job still computes them for live offers, because V5 reads them there.

**Check:** old and new code gave bit-identical V1 to V4 probabilities on real NFL, NBA and NHL finals. Offers in that check were synthetic, two markets per sport, 739 scored rows for each model.

| Sample | Training rows, before | After | V1 scoring, before | After |
| --- | --- | --- | --- | --- |
| NFL, 892 rows | 3.1 s | 0.1 s | 3.9 s | 1.6 s |
| NBA, 737 rows | 4.6 s | under 0.1 s | 5.1 s | 1.2 s |
| NHL, 537 rows | 6.8 s | under 0.1 s | 3.4 s | 1.3 s |

These samples used one season or less of history, so production savings still need to be measured. No frozen file, gate or forecast changed. The V2 to V5 evaluation reports are not faster, because they call the frozen evaluators directly.

The first early-line stage was also mislabelled: "identity" included the wait for a runner. That wait is now its own stage, `queue_and_pending`.

### Acceptances

- **Daily grade on a slow runner (#1496):** accepted. Scheduled run [51467471166](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51467471166) on merged code finished in 6 minutes.
- **NHL pregame context on days without games (#1504):** accepted. Run [51482774295](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51482774295) skipped cleanly.
- **Four-part V4 report (#1504):** still open. Run 51482870959 is waiting behind the older 51427311935.

### Other checks

- **Pending forecasts:** 36,744 at 01:18 UTC, all for games not yet played.
- **Qualification report, 02:09 UTC:** 22 slices pass the gates, 16 of those also beat a constant 50% forecast, and none is independently calibrated. Nothing was promoted.
- **Late partner captures:** the two red scheduled runs at 11:52 and 12:04 PT were late starts for the 06:00 slot, which had really been missed before #1481. No repair needed.
- **Roadmap:** unchanged. No task met its acceptance criteria in this run.

## Run started 06:15 UTC (Dec 23, 22:15 PT)

### Early-line speedup accepted (#1509, early-line half)

The first early-line runs on the merged code, [51513469790](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51513469790) and [51517862072](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51517862072), took 34 and 36 minutes from dispatch to frozen forecasts, against about three hours before. Preparing training rows took 11 to 15 seconds per job instead of 865 to 1,375. They scored 376 and 55 offers with all four models and deferred none. The snapshot half is still open: the first snapshot on this code is the Dec 24 07:45 PT slot.

### Scoring jobs re-read weeks of repeated grades

Every daily settlement document starts from the previous one, so it already holds all earlier forecasts. `readGrades` still read every document in its 45-day window. It now stops at the newest daily documents: today and yesterday in full, and further back only when neither day has a daily grade.

Read-only check on the real archive ([51527037330](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51527037330)):

| | Every document | Newest only |
| --- | --- | --- |
| Documents | 63 | 28 |
| Read time | 349 s | 186 s |
| Distinct rows | 346,286 | 306,457 |

The 39,829 rows found only in older documents are all outdated pending versions. No forecast and no decided result is missing. Standard, Goblin, Demon and Underdog alternate rows, market lines and freeze clocks are byte-identical both ways. This relies on daily grades never being more than 14 days apart, which is how far back the grader looks for its predecessor.

### V1 and V2 no longer refit markets for a discarded table

Snapshots and early-line runs already skipped the per-feature refits for V3 and V4. The same step for V1 and V2 also only fills a table those jobs discard. It is now skipped too. The comparison on the real Dec 21 snapshot ([51526480861](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51526480861)) is bit-identical for both models on all 10,836 rows (NBA 8,336, NHL 1,312, NFL 1,188).

The time saved in production is not shown yet. One-market local samples ran 15 to 40 percent faster, but in the snapshot comparison the pass without refits took slightly longer in every sport: 1,464 against 1,420 seconds for NBA, 1,215 against 1,170 for NHL and 870 against 781 for NFL. That pass runs first and also fills the opponent-factor cache the second pass reuses, so the two times are not a fair comparison. Judge it on the `score_v1` and `score_v2` stages of the next early-line runs (883 to 926 and 574 to 986 seconds before).

### Next: settlement documents are still growing

The daily document grew from 277 MB on Dec 16 to 607 MB on Dec 23, about 47 MB a day. Reads fail closed at 1.5 GB, which that pace reaches around Jan 11. The writer needs to stop carrying every old row forward, or to store them in a separate document, before then. Not started.

### Other checks

- **Pending forecasts, 05:29 UTC:** 21,751, all for games not yet played.
- **Qualification report, 05:10 UTC:** no slice is independently calibrated. Nothing was promoted.
- **Goblin and Demon tier report:** run 51510731527 is on the faster code and still running.
- **Four-part V4 report:** run 51482870959 is still running.
- **Failures since Dec 23 18:00 UTC:** none new in this lane. The Neon staging failures match the known free-plan quota.
- **Roadmap:** unchanged. No task met its acceptance criteria in this run.

## Run started 09:15 UTC (01:15 PT)

### Daily settlement documents no longer repeat every earlier row

Each daily grade stored every earlier forecast again: 607 MB on Dec 23, growing about 47 MB a day toward the 1.5 GB read limit. A daily document now stores only the rows that are new or changed since an earlier document. It pins that document by key, SHA-256 and row count. `readSettlement` checks the pins and returns the complete list, so graders, reports and scoring jobs did not need changes. When one day's changes reach 200 MB, that document becomes a pinned base too.

Read-only check on the real archive ([51554382786](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51554382786)):

| Dec 23 document | Rows | Rows stored | Size before | Size now | Completed bytes |
| --- | --- | --- | --- | --- | --- |
| Primary | 248,801 | 17,983 | 607 MB | 40.5 MB | identical |
| Recovery | 248,801 | 17,983 | 607 MB | 40.5 MB | identical |

- **Safety:** the writer stops if its document would not read back the same. A missing, altered or mismatched base stops the read. Older code stops on the new kind instead of using partial rows.
- **Dependency:** earlier daily documents must never be deleted, because later ones point to them.
- **Still growing:** the rows held in memory by scoring jobs. This change limits file size only.
- **Not accepted yet:** needs the next scheduled daily grade to store a delta, and a scoring job to read it.

### NFL history validation ran out of memory

The history validation workflow failed three times from 07:20 UTC (51534916046, 51538061018, 51545776288) with a full 4 GB heap in its NFL worker. Its successful runs also start the same-day grade, so those starts were missed. ChatGPT traced part of it to the NFL file cache (PR #1522).

The larger cause was repetition: 102 archived 2026 specialist documents and 102 fantasy documents each repeat every earlier player-game. That was 4.9 million specialist rows for 224,050 distinct results. The worker now keeps one copy of unchanged rows, with the earliest availability, and releases unused season files. Only this worker uses the new option.

On current data the worker finishes under a 1.5 GB heap with the same 640,740 rows and 24 conflicts. Its metrics differ from the full read by at most 2.3e-16, from the order of summation. Acceptance: the next ordinary validation run on merged code.

### Acceptances

- **Four-part V4 report (#1504):** accepted. Run [51482870959](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51482870959) published; its slowest part took 260 of 355 minutes.
- **Newest settlements and V1/V2 refits (#1517), early-line half:** accepted. Three runs froze on merged code. V1 scoring took 506 and 638 seconds in the two checked runs, against 883 to 926 before. V2 took 787 and 842 seconds, inside its earlier range, so no V2 saving is shown. The snapshot half waits for the 07:45 PT slot.

### Other checks

- **Neon staging intake:** still failing on the free-plan quota. No change here.
- **Roadmap:** unchanged. No task met its acceptance criteria in this run.

## Run started 12:15 UTC (04:15 PT)

### The grade report was 12 minutes from its limit

The paper-grade report (settlements, calibration research and the qualification report) has a 90-minute limit. Run [51566607810](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51566607810) took 78 minutes, against 54 a day and a half earlier. If it times out, the qualification refresh is skipped, because that step runs near the end.

The largest single step was the sportsbook comparison, at 24 minutes. Each captured sportsbook event has its own clock, and every clock parsed and hashed the whole committed roster and schedule archive again. An NFL clock costs about 5 seconds, and the run had 290 events. The step now keeps one verified copy of each file and archived packet while it works. The rules for what was known at each clock still run every time. The V5 report resolves the same quotes, so it uses the same reader.

- **Same events:** cached and fresh reads of the committed archive were identical at every clock compared. Six of those clocks had upcoming games (2 to 14 events); the committed roster archive ends Nov 29, so December clocks return none from it and rely on the archived packets. A new test covers such a packet and a failed read.
- **Speed, measured locally:** ten NFL clocks took 5.7 seconds instead of 52.4; ten NBA clocks 1.2 instead of 4.1.
- **Memory:** the kept copies hold about 650 MB, so the step now resolves quotes before it loads settlements and releases the copies in between.
- **Not accepted yet:** needs a paper-grade run on merged code with a shorter sportsbook step and the same kind of counts (last: 286 of 290 events matched, 17,873 of 18,084 rows resolved).

The other steps still load the settlement archive separately, 3 to 5 minutes each. That is the next saving if the report grows again.

### Acceptances

- **NFL history validation memory (#1523):** accepted. Runs [51558103325](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51558103325), 51564423495 and 51579891395 passed on merged code, and each started the same-day grade.
- **Daily settlement changes (#1523):** still open. Today's primary grade was written at 09:26 UTC by a run on older code (664 MB, full copy). The next daily document is the first that can be stored as changes only.

### Other checks

- **Early-line run 51570438868** failed because GitHub lost contact with the V2 job's machine after 57 minutes. The other three models finished. No forecasts were written, so its offers stay pending for the next run, 51580073434, which was scoring at 12:20 UTC. V2 took 11 to 15 minutes in the three runs before it. One loss does not show a cause; if it repeats, check V2 memory first.
- **Qualification report, 11:37 UTC:** 46 slices pass the gates, up from 22. The increase includes the separate NBA lines from The Odds API, which reached 10 slates. Those are thresholds, not verified PrizePicks offers. 32 of the 46 beat a constant 50% forecast, none is independently calibrated, and nothing was promoted.
- **Pending forecasts, 10:43 UTC:** 16,687, all NFL games not yet played.
- **Roadmap:** unchanged. No task met its acceptance criteria in this run.

### Context readiness runs out of memory (found after this run)

The NFL worker of the context readiness check has failed three times since 12:20 UTC ([51583776875](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51583776875), 51584659332, 51587033482). The cause is the one #1523 fixed for history validation: repeated NFL archive rows. ChatGPT holds an active claim on the script, so it was not edited here.

Passing the `oneCutoff` option from #1523 fixes it locally. Same NFL cutoff, both ways:

| | Now | With the option |
| --- | --- | --- |
| Rows loaded | 5,665,222 | 518,937 |
| Heap after loading | 5,346 MB | 242 MB |
| Rows after cleaning | 640,740 | 640,740 |

The cleaned rows are the same set in a different order, and the 150 test scopes are byte-identical. The step that attaches archived packets was not checked. Handoff: `cm-20261224-readiness-nfl-one-cutoff`.

## Run started 15:15 UTC (07:15 PT)

### The Odds API NFL research job ran out of memory

The 06:05 PT Odds API recovery run ([51600889094](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51600889094)) captured its events and verified them in the archive. Its second job, which evaluates the archived non-NBA lines against past results, then failed with a full 4 GB heap. The cause is the one already fixed for history validation (#1523) and context readiness (#1534): repeated NFL archive rows.

That job now uses the same single-cutoff reader for NFL events. NBA and NHL are unchanged. Local comparison on the current archive, same NFL cutoff:

| | Before | Now |
| --- | --- | --- |
| History rows loaded | 5,665,222 | 518,937 |
| Peak heap while evaluating | 7,161 MB | 666 MB |
| Evaluated rows | 3,459 | 3,459, byte-identical |

- **Scope of the check:** 30 markets for the players of eight teams, using a constructed schedule and lines. The archived team and injury packets were not attached.
- **What was lost:** the 06:00 research file for the NFL events. The captured lines are safe. No forecast freeze depends on that file, and it was not replayed.
- **Not accepted yet:** needs a recovery run on merged code that archives new NFL events. Runs that skip an already captured slot do not count.

### Acceptances

- **Faster grade report (#1531):** accepted. In run [51602042383](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51602042383) the sportsbook step took 6.9 minutes, against 21.1 in run 51582032283. It matched 294 of 298 events and resolved 18,342 of 18,553 rows, the same counts as the report before it.

### Other checks

- **Pending forecasts, 14:32 UTC:** 16,687, all NFL games not yet played.
- **Qualification report, 14:08 UTC:** 46 slices pass the gates and 32 of those beat a constant 50% forecast. None is independently calibrated, and nothing was promoted. The calibration check needs 20 training slates and 10 later held-out slates, and no slice has reached a held-out slate yet.
- **07:45 PT snapshot:** due after this checkpoint. It is the first on the faster scoring code (#1509, #1517).
- **Roadmap:** unchanged. No task met its acceptance criteria in this run.

## Run started 18:15 UTC (10:15 PT)

### Two jobs failed although nothing was wrong

- **NHL grading:** run [51632060990](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51632060990) worked for 24 minutes and then failed, because its last step requires at least one game and there were no NHL games on Dec 23. It would have failed again on each run through Dec 26. The workflow now asks the official NHL schedule first and skips only when the previous Pacific day lists zero games. If the schedule is unreachable or malformed, it grades as before.
- **NBA archive recovery:** run [51618908443](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51618908443) started when a merge landed at 07:52 PT, before the 09:00 slot existed, and reported that slot as missing. Its 06:00 slot replayed all four events. A slot that has not opened yet is now reported as `slot_not_open_yet`. Any opened slot must still be archived and verified, or the job fails.

### Settlement files are parsed as strictly in pieces as in whole

ChatGPT found that the reader for large settlement files accepted missing, repeated or trailing commas between rows, which a normal JSON read rejects (`cg-20261224-settlement-ranged-separator-parity`). It now rejects them too. The new test compares eleven row layouts, in both document kinds and five piece sizes, with `JSON.parse`; it fails on the old reader. No damaged file is known, and valid files read the same.

### Acceptances

- **Odds API NFL research memory (#1535):** accepted. The 09:05 PT run [51630879853](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51630879853) archived three new NFL events and evaluated 2,591 NFL rows.
- **Faster snapshots (#1509, #1517):** accepted. The 07:45 PT snapshot [51617770132](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51617770132) scored all 9,142 rows with every model, passed the identical check and finished at 08:58 PT. Preparing training rows took 368 seconds, against 2,465 on Dec 23 with twice as many rows. The Dec 23 snapshot finished at 10:16 PT.
- **Daily settlement changes (#1523), writing half:** accepted. Run [51639009338](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51639009338) stored 28,533 of 277,334 rows (58.3 MB) and read the document back. The reading half needs a report that starts after 18:02 UTC.

### Other checks

- **Pending forecasts, 17:45 UTC:** 23,874 (NFL 21,003, NBA 2,871), all for games not yet played.
- **Qualification report, 17:21 UTC:** 46 slices pass the gates and 32 of those beat a constant 50% forecast. None is independently calibrated, and nothing was promoted.
- **Evaluation reports:** V2, V3 and V4 were still running at 18:16 UTC.
- **Roadmap:** unchanged. No task met its acceptance criteria in this run.

## Run started 21:15 UTC (13:15 PT)

### Grade report close to its time limit again

Run [51654510064](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51654510064) took 82 of its 90 minutes, on a slow runner. The three before it took 58, 70 and 68. Nine of its steps each read the settlement archive again, about 5.5 GB for the longer lookbacks.

Downloading is the smaller part. On a runner, the 664 MB file for Dec 24 downloads in about 6 seconds and takes 18 to 25 to read. Most of the rest goes into parsing rows that the previous file already contained, because the full daily files up to Dec 24 repeat each other.

The settlement reader now:

- **Reuses repeated rows.** A row with the same SHA-256 as one in the previous large file is not parsed again. Daily and intraday files are tracked separately.
- **Downloads four pieces at a time.** They are still hashed and parsed in order.

Results, digests and failure rules are the same. Tests cover out-of-order arrival, a failed or short piece, changed and reordered rows, and other file layouts. All scoring and report jobs that read settlements use this reader.

- **Real archive:** a run comparing both readers at the same clock was waiting for a free runner when this was written. The pull request carries its result and merges only if the rows are identical.
- **Not accepted yet:** needs the first grade report on merged code to publish with the same kind of counts and shorter settlement steps.

### Acceptances

- **Daily settlement changes (#1523), reading half:** accepted. Run [51639838367](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51639838367) read the first changes-only file and published at 19:40 UTC.
- **False failures (#1537):** both skips passed live, NHL grading in run [51647586659](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51647586659) and NBA recovery in run [51647586615](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51647586615). NHL grading must still be seen grading normally after the Dec 26 games.

### Other checks

- **Pending forecasts, 20:14 UTC:** 23,874 (NFL 21,003, NBA 2,871), all for games not yet played.
- **Qualification report, 19:40 UTC:** 46 slices pass the gates and 32 of those beat a constant 50% forecast. None is independently calibrated, and nothing was promoted.
- **Evaluation reports:** the V2, V3 and V4 runs open at the last checkpoint finished green.
- **Forecasts left out of qualification:** the report counts 44,604 model forecasts as conflicting. The rule drops a forecast when the same model gives the same frozen offer a different probability in a later snapshot. This is the intended, tested rule and was not changed. Why the values differ was not checked.
- **Roadmap:** unchanged. No task met its acceptance criteria in this run.

## Run started 00:15 UTC Dec 25 (16:15 PT)

### The previous reader change did not shorten the grade report

Run [51679346205](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51679346205), the first on #1547, published normally but took 73 of its 90 minutes, and its settlement steps were no shorter. #1547 is not accepted.

**Cause.** `fetch` delivers a large file as thousands of small buffers. Node counts these as external memory and keeps starting garbage collections for them. That is cheap in an empty process and slow once a job holds more than a gigabyte of rows. In a local reproduction the same 232 MB file took 2 seconds in an empty process and 7 to 15 with 1.5 to 2.3 GB held, with "external memory pressure" as the logged reason.

**Repair.** Settlement files are now downloaded in a worker thread, which has its own small memory, into five reused shared buffers. The main thread hashes and parses them in order as before. Checks, retries, digests and error codes are unchanged. If the worker cannot run, the range is read the old way.

Real archive, probe run [51694245457](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51694245457). The "#1547" column is from the earlier run [51672509712](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51672509712), on another runner:

| Load | #1547 | Now |
| --- | --- | --- |
| 7 days | 190 s | 79 s |
| 21 days | 392 s | 129 s |
| Grades for the scoring jobs | 203 s | 80 s |

The probe also runs main's reader at the same clock. The pull request carries that comparison and merges only if the rows are identical.

- **Not accepted yet:** needs the first grade report on merged code to publish with clearly shorter settlement steps.

### Other checks

- **Pending forecasts, 23:20 UTC:** 31,450 (NFL 25,662, NBA 5,788), all for games not yet played.
- **Qualification report, 22:44 UTC:** 46 slices pass the gates and 32 of those beat a constant 50% forecast. None is independently calibrated, and nothing was promoted.
- **Failures since the last run, both outside this lane:** the NHL rankings refresh stopped because another job changed the same public files first (run 51690959498), and the Neon public report intake failed (run 51687568559).
- **Roadmap:** unchanged. No task met its acceptance criteria in this run.

## Run started 03:15 UTC Dec 25 (19:15 PT)

No code changed in this run.

- **Faster settlement reads (#1555): accepted.** Run [51701682874](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51701682874), the first grade report to finish on merged code, published in 32 minutes. The two before it, on older code, took 73. Settlement steps fell from 3 to 7 minutes to 1 to 3, and the qualification step from 19 to 9.
- **Early-line forecasts:** runs [51705587436](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51705587436) and [51709423201](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51709423201) succeeded on the same code, reading grades in 96 and 98 seconds. The pregame snapshot has not run on it yet; the Dec 25 07:45 PT slot is the first.
- **Pending forecasts, 02:09 UTC:** 31,450 (NFL 25,662, NBA 5,788), all for games not yet played.
- **Qualification report, 02:28 UTC:** 46 slices pass the gates and 32 of those beat a constant 50% forecast. None is independently calibrated, and nothing was promoted.
- **V5, 00:06 UTC:** still no better than V4 on held-out rows (four slates), so there is no freeze proposal.
- **Forecasts left out as conflicting (44,604):** ChatGPT is measuring the causes in #1558, so this lane did not start a second check.
- **Failures in the last day:** those in this lane were already repaired by #1523, #1535 and #1537, or came from a lost runner. The Neon intake fails because the free plan's monthly transfer quota is used up until Jan 1, which Infrastructure already tracks.
- **Roadmap:** unchanged.
