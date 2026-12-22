-- R001 apply. Owner approval: Willow 2026-12-22 ~15:10 PT ("Do both"). Staging branch br-royal-band-beb3c6j5 only.
-- Run as the database owner in ONE transaction (psql -1 -f), after the dry run, outside protected windows.
-- Removes only redundant Neon copies of predictions (see dry run). Archived snapshot documents in R2 are the source of
-- truth and are untouched; snapshot_documents keeps every archive key and digest, so any removed row can be reloaded.
-- Only the row-level immutability trigger on props.predictions is disabled, and only inside this transaction; the
-- script refuses to commit unless the trigger is enabled again. No other table, trigger, grant or role changes.
SET LOCAL lock_timeout = '10s';
CREATE TEMP TABLE r001_before ON COMMIT DROP AS
 SELECT count(DISTINCT (offer_pk, model)) AS pairs FROM props.predictions;
ALTER TABLE props.predictions DISABLE TRIGGER predictions_immutable;

WITH ordered AS (
 SELECT p.id,
  lag(p.model_revision) OVER w AS prev_rev, lag(p.p_higher) OVER w AS prev_p, lag(p.historical_higher) OVER w AS prev_h,
  lead(p.id) OVER w AS next_id, p.model_revision, p.p_higher, p.historical_higher
 FROM props.predictions p
 WINDOW w AS (PARTITION BY p.offer_pk, p.model ORDER BY p.predicted_at, p.id)
), redundant AS (
 SELECT id FROM ordered
 WHERE prev_rev IS NOT NULL AND next_id IS NOT NULL
  AND model_revision = prev_rev AND p_higher = prev_p AND historical_higher IS NOT DISTINCT FROM prev_h
)
DELETE FROM props.predictions p USING redundant r WHERE p.id = r.id;

ALTER TABLE props.predictions ENABLE TRIGGER predictions_immutable;

DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'props.predictions'::regclass
                AND tgname = 'predictions_immutable' AND tgenabled = 'O') THEN
  RAISE EXCEPTION 'R001: immutability trigger not re-enabled; rolling back';
 END IF;
 -- Every (offer, model) pair that had a prediction still has one.
 IF (SELECT count(DISTINCT (offer_pk, model)) FROM props.predictions) <> (SELECT pairs FROM r001_before) THEN
  RAISE EXCEPTION 'R001: lost an offer/model pair; rolling back';
 END IF;
END $$;
-- After COMMIT, reclaim space in a separate statement (not in a transaction): VACUUM FULL props.predictions;
