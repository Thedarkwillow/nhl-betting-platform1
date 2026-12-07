# nflverse participation data: licence handling

- Source: nflverse `pbp_participation` releases. Per the nflreadr release notes, participation data from 2023 onward is provided by FTN Data via nflverse under CC-BY-SA 4.0 and must be credited to FTN Data via nflverse.
- Handling in this repository: the licensed dataset is downloaded to a temporary runner directory by `nfl-participation-snap-evaluation.yml`, aggregated, evaluated and discarded. It is never committed, uploaded as an artifact, or republished. `test/evaluate-nfl-snaps.test.cjs` fails if a participation data file is tracked.
- Published output: aggregate accuracy statistics only (MAE, RMSE, bias, sample counts) with the attribution string in `scripts/evaluate-nfl-snaps.cjs`. No per-player or per-play derived rows.
- Share-alike: any release of derived per-player or per-play rows would need to be offered under CC-BY-SA 4.0 and has NOT been authorised. Treat the aggregate metrics as outside that, but this is a licensing interpretation, not legal advice; confirm before widening publication.
- Keep separate from CC BY 4.0 nflverse stats already archived under `research/pickfinder-public-nfl-v1`.
- Pro Football Reference `snap_counts` are NOT used (Sports Reference data-use restrictions).

## Owner authorization and research lane (2026-12-06 Pacific)

- The owner authorized appropriately licensed nflverse and FTN participation data for internal statistical research and model evaluation, subject to CC BY 4.0 (nflverse stats) and CC BY-SA 4.0 (FTN participation), with "FTN Data via nflverse" attribution.
- `nfl-participation-research.yml` downloads `pbp_participation_<season>.csv` for 2023 to 2026 (a season that is not published is skipped) into the runner's temporary directory, aggregates per-game offensive play counts per player and team (`scripts/aggregate-nfl-participation.cjs`) and deletes the files. Nothing is committed or uploaded; `test/nfl-participation-research.test.cjs` fails if a participation file is tracked.
- `scripts/evaluate-nfl-participation-challengers.cjs` attaches those counts to NFL finals and scores an experimental snap-share challenger (`snapShareFTN`) against the graded paper forecasts. Results go to restricted R2 (`morning/nfl-participation-research-v1/`), with aggregate metrics only in the log, and the attribution string in every result.
- Separation: the public challenger evaluation never attaches participation, and its contract rejects any FTN-derived result (`validatePublic`). FTN-derived models stay experimental and out of production intake until the share-alike obligations for any derived output are resolved.
- Availability: participation files carry no per-game publication clock, so a game's counts are treated as available 7 days after kickoff. This is a stated assumption; results are retrospective research, not prospective qualification.
- Routes: participation includes the route of the targeted receiver on pass plays only. That is not route participation for every receiver and is not used as such.

## Pro Football Reference snap counts

- nflverse `snap_counts` are sourced from Pro Football Reference (Sports Reference). The nflverse CC BY 4.0 grant excludes separately licensed datasets, so the nflverse release does not convey rights to Sports Reference data, whose terms restrict data use and redistribution.
- They remain unused. Using them requires written permission from Sports Reference (owner action).
- BDL archives are reused for NFL box-score workload where the backup covers them. Whether they hold any snap or route fields has not yet been verified against the archived pages.

## CC BY-SA 4.0 obligations and what may be published (2026-12-07 review)

This section applies the licence text (https://creativecommons.org/licenses/by-sa/4.0/legalcode) to our uses. It is an engineering reading, not legal advice; the open questions at the end need publisher clarification or legal review before any publication widens.

**Obligations when sharing the licensed material or an adaptation of it (sections 3(a) and 3(b)):**

- Attribution: credit "FTN Data via nflverse", name the licence and link it, link the source, and say whether changes were made.
- Share-alike: an adaptation that is shared must be licensed under CC BY-SA 4.0 (or a compatible licence). No added terms or technical measures may restrict recipients' rights under it.
- The obligations attach only when the material is shared. Internal use (download, aggregate, evaluate, discard) shares nothing, which is why the restricted lane is compliant as built.

**What counts as an adaptation (our working classification):**

| Output | Classification | Publication status |
| --- | --- | --- |
| Raw participation files | Licensed material | Never committed or published |
| Per-game, per-player snap counts and team play counts (the aggregate intermediate) | Adaptation: a database derived from the licensed data | Restricted; publishable only under CC BY-SA 4.0 with attribution |
| Per-player derived features (snap share, per-snap rates) | Adaptation | Restricted; same as above |
| Per-offer probabilities from the snap-share model | Unclear: each output is computed from the adapted data | Not published; open question 1 |
| Aggregate evaluation metrics (Brier, hit rate, sample counts over hundreds of rows) | Probably not an adaptation: no licensed content is reproduced | Logged with attribution; open question 2 |
| Model code (scripts, evaluator) | Not an adaptation: contains no licensed data | Published under the repository's existing terms |
| Website and unrelated code | Not affected | Unchanged; share-alike does not extend to separate works |

**Would releasing the derived datasets under CC BY-SA 4.0 resolve the blocker?** For the adaptations above, yes: share-alike is satisfied by offering that specific dataset under CC BY-SA 4.0 with attribution. Only that dataset takes the licence, not the website or other data. Two limits remain: the published dataset could not be combined into a single database with data under incompatible terms (for example restricted provider data), and it must stay separate from the CC BY 4.0 nflverse stats lane.

**Open questions (owner, publisher or legal review):**

1. Are per-offer model probabilities computed from snap-derived features adaptations of the database? This decides whether snap-informed predictions can appear on the website at all.
2. Confirm that aggregate accuracy metrics fall outside share-alike.
3. Confirm the attribution wording with FTN and nflverse.

Until these are answered, the snap-share challenger stays out of production intake and website predictions.
