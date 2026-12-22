-- R001 dry run (read-only). Owner approval: Willow 2026-12-22 ~15:10 PT ("Do both"), Neon retention.
-- Counts what R001_predictions_change_points_apply.sql would remove. Prints counts and sizes only; no row data.
-- A prediction row is redundant when the previous row for the same offer and model (ordered by snapshot clock) has the
-- same model_revision, p_higher and historical_higher. Kept: every change point and the last row per offer and model.
WITH ordered AS (
 SELECT p.id,
  lag(p.model_revision) OVER w AS prev_rev, lag(p.p_higher) OVER w AS prev_p, lag(p.historical_higher) OVER w AS prev_h,
  lead(p.id) OVER w AS next_id, p.model_revision, p.p_higher, p.historical_higher
 FROM props.predictions p
 WINDOW w AS (PARTITION BY p.offer_pk, p.model ORDER BY p.predicted_at, p.id)
)
SELECT
 (SELECT count(*) FROM props.predictions) AS predictions_total,
 count(*) FILTER (WHERE prev_rev IS NOT NULL AND next_id IS NOT NULL
   AND model_revision = prev_rev AND p_higher = prev_p AND historical_higher IS NOT DISTINCT FROM prev_h) AS predictions_redundant,
 pg_size_pretty(pg_total_relation_size('props.predictions')) AS predictions_size,
 pg_size_pretty(pg_database_size(current_database())) AS database_size
FROM ordered;
