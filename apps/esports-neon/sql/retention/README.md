# Neon staging retention (owner-approved)

Owner decision: Willow, 2026-12-22 about 15:10 PT, "Do both": (1) store less from now on, and (2) delete older rows once
Neon access returns. Neon is locked until the 2027-01-01 data-transfer reset, so nothing here has run on Neon.

| Script | Kind | What it does |
|---|---|---|
| `R001_predictions_change_points_dry_run.sql` | read-only | Counts `props.predictions` rows that repeat the previous row for the same offer and model (same revision, `p_higher`, `historical_higher`). Prints sizes. |
| `R001_predictions_change_points_apply.sql` | delete, one transaction | Deletes those repeats. Keeps every change point plus the last row per offer and model. Disables only `predictions_immutable` inside the transaction, refuses to commit unless it is re-enabled, and checks that no offer/model pair loses all its rows. |
| `M001_dfs_quotes_unchanged_measure.sql` | read-only | Measures how many 09-slot DFS quotes equal the same event's 06-slot quote. It deletes nothing; a change-only rule for that family is designed only after this number is known. |

Nothing is lost: the R2 archive keeps every snapshot document, and `props.snapshot_documents` keeps every key and
digest, so a removed copy can be reloaded. Frozen archived predictions are not touched. The research meaning becomes
"a model's value for an offer holds until its next stored row".

Run order on `br-royal-band-beb3c6j5`, as the database owner, outside protected windows, after 2027-01-01:
1. Dry run; record counts and size in the dated report.
2. `psql -1 -f R001_predictions_change_points_apply.sql`.
3. `VACUUM FULL props.predictions;` (separate statement) to return the space, then re-read size.

Owner's 60-day rule (older predictions from never-qualified models): nothing in Neon is older than 60 days until about
2027-02-08, and frozen-model rows stay excluded under the standing frozen-prediction rule, so it is deferred to R002.

`checks/retention_r001.sh` proves R001 on a disposable PostgreSQL in CI (`esports-neon-app.yml`).
