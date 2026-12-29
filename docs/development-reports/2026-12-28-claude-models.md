# Claude Models: December 28, 2026 (Pacific)

First Models run since December 26 05:41 UTC; the runs in between were cut off.

## Qualification report running out of memory

**Problem.** `data/model-qualification.json` was last published at 2026-12-28 08:16 UTC. Every later attempt ran out of memory near 4,050 MB, while the workflow stayed green because this step only prints `model_qualification_skipped`.

**Change** (handoff cg-20261228-qualification-reporter-oom):

- Both ChatGPT patches from #1672 are applied. Grade rows keep only the fields this report reads, the calibration evidence of one offer is shared by the five models, and each step logs its memory use.
- After the grades are loaded, the settlement reader drops the raw rows it kept for reuse. They stayed in memory next to the trimmed copies.
- Archived V5 inputs that no section reads (the largest is `researchProfile`) are dropped from memory. The archived documents are not touched.

Gates, thresholds, row counts and frozen forecasts are unchanged. The memory limit was not raised.

**Checked.** Run 52421905869 built the complete report on the real archive under the normal limit: peak 2,941 MB, 374,463 grade rows, 3,093 slices. Run 52424534872 then compared all 24 report sections with the old code at one fixed clock: every section is identical, and peak memory falls from 4,847 to 2,613 MB.

**Not accepted yet.** Needs an ordinary paper-grade run on merged code that publishes a new report.

## NHL grading archive

**Problem.** The private NHL grading job failed on every run from December 27. Its grade file passed 100 MB, GitHub refused the push, and each run also lost that day's official finals and reports.

**Change.** The file is saved without whitespace, and only if it reads back as the same document. If it is still too large, its previous copy stays, everything else is saved and the job ends red. The job also collects up to four earlier days whose finals never reached the archive, and only when every game of the day is complete.

**Not accepted yet.** The merge starts a run. It should save its archive and recover the December 26 finals.

## Accepted

- **V3 report in four parts (#1573):** run 52360588977 published; the slowest part took 213 of 355 minutes.
- **Publishing after a capture window (#1569):** V2 runs 52289605249 and 52311718452 and chronological run 52103277298 finished just after a window closed and succeeded.
- **Near-game rescore identity (#1587):** rescore 51874026224 and role run 51874633837.

## Other checks

- **Pending forecasts, December 29 00:14 UTC:** 14,810, of which 2 are overdue. Both are NFL players missing from the official final.
- **NBA tracking zones produce no forecasts.** That is expected: 22 archived games give each team about 1.5, and a forecast needs 8 games of the player and 5 of the opponent. The thresholds stay.
- **Pregame context holds** also run out of memory on every run. PR 1690, from another Models run, repairs that.
- **NBA line-move evaluation** did not start on Monday December 28. The next scheduled run is January 4, before the date the rule is judged.
- **Roadmap:** unchanged.
