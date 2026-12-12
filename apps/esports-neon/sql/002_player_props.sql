-- PROPOSAL for review (claude-models, handoff cg-2026-12-11-neon-model-contract). Not applied to Neon.
-- Separate schema for player-prop model predictions, grades and qualification. Kept apart from the
-- match-level esports schema (001): no shared tables, no website read grants.
-- Initial install only, in one transaction, as database owner, on a Neon branch first.
-- Every table is insert-only: UPDATE, DELETE and TRUNCATE are refused by trigger, so an archived pregame
-- prediction or a settlement can never be rewritten. Corrections are new rows in a new qualification run.
CREATE ROLE pn_props_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE pn_props_read NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE SCHEMA props;
REVOKE ALL ON SCHEMA props FROM PUBLIC;
SET LOCAL search_path = props, pg_catalog;

CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'props tables are insert-only (% on %)', TG_OP, TG_TABLE_NAME; END $$;

-- One row per immutable R2 snapshot document (morning/challenger-pregame-v1/<date>/index/<n>.json).
CREATE TABLE snapshot_documents (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 r2_key text NOT NULL UNIQUE CHECK(r2_key ~ '^morning/challenger-pregame-v1/[0-9]{4}-[0-9]{2}-[0-9]{2}/index/[0-9]+\.json$'),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 snapshot_at timestamptz NOT NULL,
 readback_at timestamptz NOT NULL CHECK(readback_at>=snapshot_at),
 model_revisions jsonb NOT NULL CHECK(jsonb_typeof(model_revisions)='object'),
 ingested_at timestamptz NOT NULL DEFAULT now()
);

-- One row per exact offer appearance (platform, offer id, as-of clock). Secondary Odds API thresholds keep
-- their own platform label and are never verified native offers.
CREATE TABLE offers (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 platform text NOT NULL, sport text NOT NULL CHECK(sport IN ('NBA','NHL','NFL','CS2','Valorant','COD','Dota2','LoL')),
 tier text NOT NULL, market text NOT NULL, offer_id text NOT NULL, as_of timestamptz NOT NULL,
 line numeric NOT NULL, start_at timestamptz NOT NULL CHECK(start_at>as_of),
 event_id text NOT NULL, player_id text NOT NULL,
 secondary_source boolean NOT NULL DEFAULT false,
 native_offer_verified boolean NOT NULL,
 CHECK(NOT (secondary_source AND native_offer_verified)),
 UNIQUE(platform,offer_id,as_of)
);
CREATE INDEX ON offers(sport,platform,tier,market);

-- Model probabilities exactly as archived. predicted_at is the snapshot clock and must precede the start.
CREATE TABLE predictions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 offer_pk bigint NOT NULL REFERENCES offers, snapshot_pk bigint NOT NULL REFERENCES snapshot_documents,
 model text NOT NULL CHECK(model IN ('v1','v2','v3','v4','v5')),
 model_revision text NOT NULL CHECK(model_revision ~ '^[0-9a-f]{8,64}$'),
 frozen boolean NOT NULL,
 predicted_at timestamptz NOT NULL,
 p_higher numeric NOT NULL CHECK(p_higher>0 AND p_higher<1),
 historical_higher numeric CHECK(historical_higher IS NULL OR (historical_higher>0 AND historical_higher<1)),
 UNIQUE(offer_pk,snapshot_pk,model)
);
CREATE FUNCTION check_pregame() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.predicted_at >= (SELECT start_at FROM offers WHERE id=NEW.offer_pk) THEN
  RAISE EXCEPTION 'prediction is not pregame'; END IF;
 IF NEW.predicted_at <> (SELECT snapshot_at FROM snapshot_documents WHERE id=NEW.snapshot_pk) THEN
  RAISE EXCEPTION 'predicted_at must equal the snapshot clock'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER predictions_pregame BEFORE INSERT ON predictions FOR EACH ROW EXECUTE FUNCTION check_pregame();

-- One independent settlement per offer appearance (shared by all models scored on it).
CREATE TABLE grades (
 offer_pk bigint PRIMARY KEY REFERENCES offers,
 outcome text NOT NULL CHECK(outcome IN ('higher','lower','push','void')),
 actual numeric, CHECK(outcome='void' OR actual IS NOT NULL),
 final_source text NOT NULL, settlement_rule text NOT NULL,
 settlement_r2_key text NOT NULL, settlement_sha256 text NOT NULL CHECK(settlement_sha256 ~ '^[0-9a-f]{64}$'),
 graded_at timestamptz NOT NULL
);

-- Each qualification report is a new run; slices are never edited.
CREATE TABLE qualification_runs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 generated_at timestamptz NOT NULL UNIQUE, report_sha256 text NOT NULL CHECK(report_sha256 ~ '^[0-9a-f]{64}$'),
 rule text NOT NULL
);
CREATE TABLE qualification_slices (
 run_pk bigint NOT NULL REFERENCES qualification_runs,
 model text NOT NULL, model_revision text NOT NULL, frozen boolean NOT NULL,
 platform text NOT NULL, sport text NOT NULL, tier text NOT NULL, market text NOT NULL,
 slates int NOT NULL CHECK(slates>=0), graded_rows int NOT NULL CHECK(graded_rows>=0),
 brier numeric, historical_brier numeric, calibration_error numeric, brier_diff_ci_high numeric,
 qualified boolean NOT NULL,
 -- The gate is restated here so a writer cannot store a qualified slice that fails it.
 CHECK(NOT qualified OR (frozen AND slates>=10 AND graded_rows>=300 AND brier_diff_ci_high<0 AND calibration_error<=0.05)),
 PRIMARY KEY(run_pk,model,model_revision,platform,sport,tier,market)
);

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['snapshot_documents','offers','predictions','grades','qualification_runs','qualification_slices'] LOOP
  EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION refuse_change()',t||'_immutable',t);
  EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION refuse_change()',t||'_no_truncate',t);
 END LOOP; END $$;

GRANT USAGE ON SCHEMA props TO pn_props_writer, pn_props_read;
GRANT INSERT, SELECT ON ALL TABLES IN SCHEMA props TO pn_props_writer;
-- Restricted research readers only. No grant to pn_website_read: restricted offers stay private.
GRANT SELECT ON qualification_runs, qualification_slices TO pn_props_read;
