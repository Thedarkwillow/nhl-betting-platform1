# 2026-12-22 — Claude Models scheduled run

## NFL kickoff weather: unmapped venues

Runs [50789301489](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50789301489), [50792644264](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50792644264) and [50906824091](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50906824091) failed with `outdoor_forecast_unverified`. All three report `unmappedVenue: 1`; the only outdoor game left in their window was NE at KC on Dec 21.

The collector needs an exact stadium ID and name match in the reviewed registry. Two 2026 schedule names were missing:

| ID | Schedule name | Reason |
| --- | --- | --- |
| KAN00 | GEHA Field at Arrowhead Stadium | The club dropped "GEHA Field" for 2026, but nflverse still uses it. Same building and coordinates. |
| BUF00 | Highmark Stadium | New stadium for 2026, no entry. Two location sources agree within about 10 m. |

Both were added. The older Buffalo name (New Era Field) stays unmapped because that building is at a different location. After the change, every remaining 2026 outdoor game in the schedule maps to one venue. Two already-played international games (London, Mexico City) remain unmapped.

Nothing is backfilled for games already played. No model, frozen file or gate changed.

Acceptance is open: a scheduled run with an outdoor game must report `unmappedVenue: 0` and `weather_packet_readback_verified`.

## Goblin tier report

ChatGPT handed the tier paths back in #1347. The last failed run, [50896767986](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50896767986), stopped while loading NFL play-by-play. Fix #1329 merged after that run started and has not yet had a production run. [Run 50961631283](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50961631283) was dispatched on main to test it. The published report is still dated Dec 10 until that run completes.

## V1–V5 on identical offers in the qualification report

Handoff `cg-20261221-v1-v5-paired-profile-fit` asked for `src/v1-v5-paired-research.cjs` (#1351) to be used by the qualification report. `data/model-qualification.json` now gets a `v1V5PairedResearch` section built from the snapshots and grades the report already loads, so there is no extra archive read.

- Only original pregame snapshots enter. Near-game V5 rescores are left out.
- It is research only. Slices, gates and qualification are unchanged.
- A synthetic audit of production size (31 snapshots, 263,500 rows) held about 600 MB. The section therefore runs only with 1.2 GB of heap free. Otherwise it reports `skipped_insufficient_heap`, and the qualification report still publishes.

Acceptance is open: the next production report must show `status: complete`.

## Prior-profile factor research in the qualification report

The reader from #1357 now runs in the same report as `v5PriorProfileResearch`. It reuses the loaded snapshots and grades and reads only the restricted feature sidecars, from Dec 21 on, with a cap of 2,000 reads. It uses the same heap guard, and hitting the cap publishes no results. It never sets a production weight. Until sidecars are captured before games it should report `no_verified_feature_rows`.

The last report job took 53 of its 60 minutes ([run 50948669895](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50948669895)). ChatGPT claims that workflow file, so handoff `cm-2026-12-22-paper-grade-job-limit` asks for more time.

## V3 and V4 evaluation reports: split into two jobs

The V4 report last published on Dec 17 ([run 49967087464](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/49967087464)). Every full run since was cancelled at its 355-minute limit, for example [50871927453](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50871927453). The V3 report took 338 minutes on Dec 21 ([run 50806557765](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50806557765)), so it was close to the same failure.

Each report scores two independent splits: development and the prospective reserve. They now run as separate jobs:

1. `prepare` loads the inputs and records the cutoff, code revision and a content digest.
2. Each split job reloads the inputs and must match the digest before it scores. Documents archived after the pin are ignored.
3. `report` joins the splits. A missing or mismatched split publishes nothing.

The frozen evaluators, cuts, gates and reserve revisions are unchanged. Inputs are reloaded rather than copied because the similar tier snapshot takes about 300 MB of archive storage per run.

On synthetic NHL data the joined V3 and V4 reports equal the serial reports byte for byte. One difference is possible in real V4 reports. The frozen NBA context keeps its league average for a day from the first game time requested on that day. Serially, the reserve split reused averages first requested by the development split. Each split now starts fresh, so NBA reserve figures may differ slightly from a serial run. The size has not been measured.

Acceptance is open: one full V4 and one full V3 run on main must publish.

## First qualified slices

The [qualification report](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50979582117) generated 2026-12-22 06:08 UTC shows 16 qualified slices out of 1,060; the previous report showed none. The NHL slices and one NBA market reached the 10-slate minimum. No gate was changed.

| Platform and tier | Sport | Markets | Models |
| --- | --- | --- | --- |
| PrizePicks Goblin | NHL | points | V1, V2 |
| PrizePicks Demon | NHL | points, shots on goal, goals, assists | V1, V2 |
| Underdog alternate | NHL | points, assists | V1, V2 |
| Underdog Standard | NBA | points | V3, V4 |

What this does and does not show:

- Qualification means a lower Brier score than the historical hit rate, with calibration error within 0.05. It does not measure profit, and payouts are not used.
- For Goblin NHL points, V1 picked the right side in 61.6% of 463 rows. Always choosing Higher also hit 61.6%, so the pick itself adds nothing yet.
- Demon results come almost entirely from Lower leans, and most Demon lines do not offer Lower.
- With 1,060 slices tested, some would pass by chance. No slice has passed the separate independent calibration check.
- No model was approved or promoted. Individual picks still need their own offer, forecast and review evidence.

The same report is the first with V1–V5 compared on identical offers. The prior-profile section reports `no_verified_feature_rows`, as expected.

## First qualified slices, and how many are playable (23:10 PT)

The 06:46 UTC report shows 16 qualified slices, up from 0, because the tenth slate was graded. The gate compares each model's Brier score with the player's historical rate. It does not check that the leaned side was on offer.

That matters most for PrizePicks Demon. The eight qualified Demon slices lean Lower almost every time (V1 points: 3,358 of 3,401 rows), and most Demon rows are More-only. In the paired V1–V5 cohort, all five models leaned to an offered side in only 7 of 7,283 decided NHL Demon rows (the nine-slate groups).

For the two qualified NHL Goblin points slices, always taking Higher did as well as the model (61.4% and 61.6%).

Changes, both informational:

- Each slice now has `offeredLean`: rows where the model's side was offered, wins, hit rate, and the always-Higher rate on those rows. PrizePicks boards captured before Dec 14 recorded Goblin and Demon as Higher-only, so earlier Lower leans count as not offered.
- `v5AdvancedResearch` adds the #1362 audit of archived context candidates, using the loaded data and the same heap guard.

Gates, qualification and frozen models are unchanged. No slice is independently calibrated and nothing is promoted.

## The qualified NBA slices do not beat a coin flip (01:20 PT)

The [08:27 UTC report](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51002183226) has 19 qualified slices. Six are NBA Underdog slices (V3 and V4). They pass because the player's historical rate is a poor forecast in those markets, not because the model is good:

| Slice | Rows | Model Brier | Historical Brier | Model hit rate | Always Higher |
| --- | --- | --- | --- | --- | --- |
| V3 Standard pra | 744 | 0.2523 | 0.2721 | 48.1% | 52.4% |
| V3 Standard points | 577 | 0.2509 | 0.2675 | 52.3% | 48.7% |
| V4 Standard points | 564 | 0.2511 | 0.2688 | 51.4% | 49.1% |
| V3 alternate ra | 448 | 0.2498 | 0.2662 | 48.7% | 53.3% |
| V4 alternate ra | 435 | 0.2503 | 0.2670 | 49.7% | 54.0% |
| V3 Standard pa | 368 | 0.2515 | 0.2677 | 47.5% | 52.4% |

A forecast of 50% on every row scores 0.2500. Five of the six score worse than that, and the sixth is level with it. The 13 qualified NHL slices all score below 0.2500, although most Demon leans there are not offered (see above).

Each slice that reaches 10 slates and 300 rows now also has `brierDiffVsNeutral` and `beatsNeutral`: the same paired comparison, resampled by slate, against a constant 50%. The report adds `qualifiedBeatingNeutral`. These fields are informational. The gate, frozen models and existing results are unchanged; adding the comparison to the gate is an owner decision.

Acceptance is open: the next production report must show the new fields.

`offeredLean` and `v5AdvancedResearch` from #1374 are confirmed in the 08:27 UTC report.

## Goblin tier report: most of the V3 and V4 time was discarded work (03:00 PT)

[Run 50961631283](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50961631283) passed prepare, so the #1329 play-by-play fix works. It then failed: three of six workers (Demon development, Demon prospective, Goblin prospective) reached the 355-minute limit while scoring V4. The parity check passed but took 340 minutes. The published report is still from Dec 10.

After writing its probabilities, each frozen model refits every market once per feature group to fill an ablation table. The tier report never uses that table. The parallel parts now skip that step by passing an empty group list during the call; the frozen files are unchanged and the list is restored afterwards.

- On a synthetic one-tier evaluation, time fell from 7.2 s to 2.1 s and the result was byte-identical.
- A new test checks that all probabilities written by V1 to V4 are the same with and without the skip.
- The serial side of the parity job still runs the full frozen path, so each production run compares the two on real data. It checks one sport only (NFL in the last run).

Acceptance is open: the first full run on this code must publish a new report. Run 51021229262 started on the old code and will probably time out.

The pregame snapshots and early-line scoring call the same function and also discard the table. They are unchanged here because they write immutable forecasts. They can use the same skip once parity passes on real data.

The V5 report ([run 50962203845](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50962203845)) succeeded.

## The same discarded work in the V3/V4 reports and snapshots (04:25 PT)

The V4 report has not published since Dec 17. In split run [50991308941](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50991308941) the reserve part finished in 256 minutes, but the development part was still scoring at 04:20 PT with a 355-minute limit.

The V4 report publishes only V4's ablation table. It also runs V1, V2 and V3, and each refits every market for a table the report drops. The V3 report does the same for V1 and V2. Both reports now skip those refits. V3 and V4 keep their own tables.

- On the synthetic league, both reports are byte-identical with and without the skip. The V4 development part fell from 4.4 s to 2.3 s and the V3 part from 2.1 s to 1.7 s. Production timing is not measured yet.
- The helper moved to `src/ablation-skip.cjs`. No frozen file changed.

Pregame snapshots and early-line scoring drop every ablation table, and snapshots take 3.5 to 5 hours. They write immutable forecasts, so they stay unchanged until the skip is proven on real rows. `verify-snapshot-parallel.yml` has a new `ablation_parity` input for that. It scores one archived snapshot's rows without the refits and then with them, and requires every V3 and V4 value to be bit-identical. It writes nothing, and it no longer shares a queue with the scheduled snapshots.

[Run 51055705306](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51055705306) is checking the Dec 21 07:45 PT snapshot.

Acceptance is open for three things: both verdicts identical in that run, a published V4 report on the new code, and a published tier report.

The V5 report also drops V4's table. Its script is in ChatGPT's active claim, so that change is handed off as `cm-2026-12-22-v5-ablation-skip`.

#1382 is accepted: the 10:48 UTC qualification report has the 50% comparison, and 13 of 19 qualified slices beat it.

## No daily grade had completed since Dec 16 (07:30 PT)

The daily settlement grade last succeeded on Dec 16 at 23:26 UTC. Every daily grade run from Dec 17 09:20 UTC on failed: the first ones stopped after 6 to 9 minutes ([50019415541](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50019415541)), and most since Dec 18 hit the 10-minute limit ([50948804463](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50948804463)). Same-day grading kept working, but it covers only the last two freeze dates. That is why 2,675 NFL rows stay pending although their official finals are archived.

Cause of the timeout: the grader built an index of about 2 million finals again for every frozen frame. It now builds it once and gives each frame its own finals.

| Local test | Old code | New code |
| --- | --- | --- |
| 24 frames, 6,704 rows, 3,000 earlier grades | 56 s | 4 s |
| 336 frames, 291,808 rows, 230,000 earlier grades (637 MB document) | not run; about 2.2 s per frame for the index alone | 49 s |

The frames in both tests are synthetic; the finals are the real archive. In the first test the stored settlement document is byte-identical. The archive was in memory, so network time is not included.

Cause of the earlier failures: not known. Those logs only say "stopped safely". The document was close to 300 MB by then and an upload had 25 seconds, so a slow upload is the most likely reason. Changes for that:

- Uploads get one extra second per 4 MB. Reads and small writes keep 25 seconds.
- A stopped run now prints a fixed reason code, and each stage prints its time and counts.
- The daily grade has a 45-minute limit and more memory. Freezes keep 10 minutes, and a grade dispatch no longer shares a queue with the backup freeze.

No frozen forecast, grading rule or gate changed.

Acceptance is open: a daily grade on main must store its document with a verified readback, and the next backlog report must drop the ready NFL rows.

## V5 report skips V4's discarded refits

ChatGPT released the script (`cg-20261222-v5-ablation-handback`). The V5 report drops V4's ablation table, so those refits are now skipped. A synthetic development report is byte-identical, and its time fell from 1.9 s to 0.4 s. The V5 revision files, gates and time limit are unchanged. Acceptance is the next ordinary V5 report on this code.

## NHL position data in the 6 AM freeze

The Dec 22 06:00 PT freeze has position data on 101 of 108 NHL PrizePicks rows; it was 0 before #1345. The packet came from the 01:49 UTC run. The new 03:10 and 04:40 PT schedule had not fired by 07:20 PT, so that part is still open.

## Production results for the morning's repairs (10:45 PT)

| Repair | Evidence | Status |
| --- | --- | --- |
| Daily settlement grade (#1402) | [Run 51101857625](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51101857625) stored and read back 231,923 rows. The 2,675 ready NFL rows cleared; 58 NFL kicker rows remain | Accepted |
| V3 report split and refit skip (#1371, #1395) | [Run 51066487457](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51066487457) published | Accepted |
| V4 report split and refit skip | [Run 51061957966](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51061957966) published, the first since Dec 17. Parts took 244 and 302 minutes | Accepted |
| V3 values without refits | [Run 51055705306](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51055705306): identical on all 10,836 rows, 1,961 s against 10,918 s | Proven |
| V4 values without refits | Same run, cancelled at 350 minutes with no verdict | Open |
| Goblin tier report | Run 51107112729 is green but skipped every scoring job | Open |

The V4 check now runs one job per sport ([run 51139375610](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51139375610)). Snapshots and early-line scoring stay unchanged until all three sports match.

The settlement document is now 570 MB against a 1.5 GB hard limit, so the earlier follow-up to stop it growing still matters.

## 1,236 NBA rows from Dec 16 could not be graded

The collector refused the official Lakers at Timberwolves final (game 22600380) on every pass from Dec 17 to Dec 20, then moved the day to a weekly retry. A read-only check on this branch found the cause. The official page and all 1,236 frozen rows say the game started at 02:30 UTC. ESPN changed its clock to the actual tip, 02:47 UTC. The collector allows a 5-minute difference.

- A late start is now accepted when the official game ID, both teams and both final scores match ESPN's final and the start was at most two hours late. The archived clock is the official one, and ESPN's clock is kept beside it. Any other mismatch is still refused.
- A refused final now records a reason code in the day receipt.
- Incomplete days are retried every two hours for seven days instead of three, so Dec 16 is retried at the next pass.

No forecast, grading rule or gate changed. Acceptance is open: the next pass must archive the game, and the NBA missing-final count must drop to 0.

## Cut kicker rows and tier rerun (13:20 PT)

**58 NFL kicker rows.** The last overdue NFL rows (29 field goals made, 29 kicking points, Dec 20 game) belong to a player nflverse lists as `CUT` that week. The [participation receipt](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51149068318) left them pending as `nfl_status_cut_unresolved`. The resolver now voids a cut player only when all of these hold:

- his team's snap list for the game is populated;
- he is on no other roster that week;
- he has no snap in any game that week, by player id and by name.

Anything else stays pending. No zero is inferred. On the real week 15 files, all 17 cut players meet the rule. Across the season, none of the 764 cut rows has a snap that week by player id. Acceptance: the next receipt voids 58 rows and the settlement audit lists nothing unsupported.

**Reports broken by the large settlement file.** #1420 (Infrastructure) fixed the crash that stopped the early-line, V3, V5, tier and 10:45 PT snapshot jobs. On that code, V4 report run [51169328054](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51169328054) passed the step that had crashed. The tier report was last published on Dec 10, so one full run was dispatched: [51172410223](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51172410223). Its result is pending.

## Snapshots and early-line scoring skip the discarded refits (15:20 PT)

Both now score V3 and V4 without the refits whose table they drop. The proof is the Dec 21 07:45 PT snapshot, scored both ways:

| Model | Rows | Values that differ | With refits | Without |
| --- | --- | --- | --- | --- |
| V3, all sports ([run 51055705306](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51055705306)) | 10,836 | 0 | 10,918 s | 1,961 s |
| V4, NBA ([run 51139375610](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51139375610)) | 8,336 | 0 | 9,775 s | 1,337 s |
| V4, NHL (same run) | 1,312 | 0 | 3,986 s | 848 s |
| V4, NFL (same run) | 1,188 | 0 | 1,155 s | 707 s |

V1 and V2 are unchanged and still act as the check between jobs. No frozen file, saved forecast or gate changed. Loading still takes about 35 minutes per job. Acceptance is open: the next snapshot on this code must finish with every shard verified, and an early-line run must freeze its forecasts.

The Dec 22 10:45 PT snapshot ([run 51139967875](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51139967875)) failed on the oversized grade document fixed in #1420. [Run 51169145579](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51169145579) replaces it. Its clock is 13:15 PT, so it is late evidence for the remaining games, not a 10:45 capture.

The Dec 16 Lakers at Timberwolves final was archived at 20:24 UTC with the official 02:30 UTC start. The last 1,105 rows should settle in the next daily grade.

## CS2 grades matched after a team-id change are held (17:45 PT)

Kaggle renumbered the CS2 teams, so 236 grades were matched by lineups instead of team ids. Claude Esports and ChatGPT both asked for those rows to stay out of the qualification report until organizer evidence confirms them. The reader now holds them and counts them as `changedTeamIdHeld`, whether the grade is complete or partial. A result that carries identity evidence without a clear "unchanged" value is held too.

The archived grades are unchanged, and the CS2 slices were already research only. Acceptance is open: the next report must show the count.
