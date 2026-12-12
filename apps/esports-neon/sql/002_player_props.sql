-- Hardened initial-install proposal; not applied to Neon.
-- Traditional archived player props only. Esports title adapters require separate review.
-- Run as database owner in one transaction on a disposable database or verified Neon branch first.
CREATE ROLE pn_props_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE pn_props_read NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE SCHEMA props;
REVOKE ALL ON SCHEMA props FROM PUBLIC;
SET LOCAL search_path = props, pg_catalog;

CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'props tables are insert-only (% on %)', TG_OP, TG_TABLE_NAME; END $$;

-- The index contains the document key, SHA256 and original immutable readback clock;
-- the document contains startedAt, completedAt and revisions. Keep both byte digests.
CREATE TABLE snapshot_documents (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 r2_key text NOT NULL UNIQUE CHECK(r2_key ~ '^morning/challenger-pregame-v1/[0-9]{4}-[0-9]{2}-[0-9]{2}/index/[0-9]+\.json$'),
 index_sha256 text NOT NULL CHECK(index_sha256 ~ '^[0-9a-f]{64}$'),
 document_key text NOT NULL UNIQUE CHECK(document_key ~ '^morning/challenger-pregame-v1/[0-9]{4}-[0-9]{2}-[0-9]{2}/[A-Za-z0-9_-]+-[0-9a-f]{16}\.json$'),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 snapshot_at timestamptz NOT NULL CHECK(isfinite(snapshot_at)),
 completed_at timestamptz NOT NULL CHECK(isfinite(completed_at) AND completed_at>=snapshot_at),
 readback_at timestamptz NOT NULL CHECK(isfinite(readback_at) AND readback_at>=completed_at),
 model_revisions jsonb NOT NULL CHECK(jsonb_typeof(model_revisions)='object' AND model_revisions<>'{}'::jsonb),
 CHECK(split_part(r2_key,'/',3)=split_part(document_key,'/',3)),
 CHECK(right(document_key,21)=left(sha256,16)||'.json'),
 ingested_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE offers (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 platform text NOT NULL CHECK(platform IN ('PrizePicks','Underdog','PrizePicks · Odds API threshold (secondary)')),
 sport text NOT NULL CHECK(sport IN ('NBA','NHL','NFL')),
 tier text NOT NULL CHECK(btrim(tier)<>''), market text NOT NULL CHECK(btrim(market)<>''),
 offer_id text NOT NULL CHECK(btrim(offer_id)<>''), as_of timestamptz NOT NULL CHECK(isfinite(as_of)),
 line numeric NOT NULL CHECK(line NOT IN ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric)),
 start_at timestamptz NOT NULL CHECK(isfinite(start_at) AND start_at>as_of),
 event_id text NOT NULL CHECK(btrim(event_id)<>''), player_id text NOT NULL CHECK(btrim(player_id)<>''),
 secondary_source boolean NOT NULL DEFAULT false,
 native_offer_verified boolean NOT NULL,
 CHECK(NOT (secondary_source AND native_offer_verified)),
 CHECK(secondary_source=(platform='PrizePicks · Odds API threshold (secondary)')),
 UNIQUE(platform,offer_id,as_of)
);
CREATE INDEX ON offers(sport,platform,tier,market);

CREATE TABLE predictions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 offer_pk bigint NOT NULL REFERENCES offers, snapshot_pk bigint NOT NULL REFERENCES snapshot_documents,
 model text NOT NULL CHECK(model IN ('v1','v2','v3','v4','v5')),
 model_revision text NOT NULL CHECK(model_revision ~ '^[0-9a-f]{16}$'),
 frozen boolean NOT NULL CHECK(frozen=(model<>'v5')),
 predicted_at timestamptz NOT NULL CHECK(isfinite(predicted_at)),
 p_higher numeric NOT NULL CHECK(p_higher>0 AND p_higher<1),
 historical_higher numeric CHECK(historical_higher IS NULL OR historical_higher BETWEEN 0 AND 1),
 UNIQUE(offer_pk,snapshot_pk,model)
);
CREATE FUNCTION check_pregame() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,props AS $$
DECLARE o props.offers%ROWTYPE; s props.snapshot_documents%ROWTYPE;
BEGIN
 SELECT * INTO STRICT o FROM props.offers WHERE id=NEW.offer_pk;
 SELECT * INTO STRICT s FROM props.snapshot_documents WHERE id=NEW.snapshot_pk;
 IF NEW.predicted_at IS DISTINCT FROM s.snapshot_at OR o.as_of>NEW.predicted_at THEN
  RAISE EXCEPTION 'prediction clock must equal original snapshot start and follow offer observation'; END IF;
 IF s.readback_at >= o.start_at-interval '15 minutes' THEN
  RAISE EXCEPTION 'immutable archive readback must precede start by more than 15 minutes'; END IF;
 IF (s.model_revisions->>NEW.model) IS DISTINCT FROM NEW.model_revision THEN
  RAISE EXCEPTION 'revision does not match archived snapshot'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER predictions_pregame BEFORE INSERT ON predictions FOR EACH ROW EXECUTE FUNCTION check_pregame();

-- A settled row cannot be replaced. Provenance must be independently verified by the writer.
CREATE TABLE grades (
 offer_pk bigint PRIMARY KEY REFERENCES offers,
 outcome text NOT NULL CHECK(outcome IN ('higher','lower','push','void')),
 actual numeric CHECK(actual NOT IN ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric)),
 CHECK(outcome='void' OR actual IS NOT NULL),
 final_source text NOT NULL CHECK(btrim(final_source)<>''),
 settlement_rule text NOT NULL CHECK(btrim(settlement_rule)<>''),
 settlement_r2_key text NOT NULL CHECK(settlement_r2_key ~ '^morning/paper-cal-v1/assessments/([A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+\.json$'),
 settlement_sha256 text NOT NULL CHECK(settlement_sha256 ~ '^[0-9a-f]{64}$'),
 graded_at timestamptz NOT NULL CHECK(isfinite(graded_at))
);
CREATE FUNCTION check_grade() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,props AS $$
DECLARE o props.offers%ROWTYPE;
BEGIN
 SELECT * INTO STRICT o FROM props.offers WHERE id=NEW.offer_pk;
 IF NEW.graded_at<o.start_at THEN RAISE EXCEPTION 'grade precedes event'; END IF;
 IF NEW.outcome<>'void' AND NEW.outcome IS DISTINCT FROM
  (CASE WHEN NEW.actual>o.line THEN 'higher' WHEN NEW.actual<o.line THEN 'lower' ELSE 'push' END) THEN
  RAISE EXCEPTION 'grade disagrees with exact threshold'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER grades_after_start BEFORE INSERT ON grades FOR EACH ROW EXECUTE FUNCTION check_grade();

CREATE TABLE qualification_runs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 generated_at timestamptz NOT NULL UNIQUE CHECK(isfinite(generated_at)),
 report_sha256 text NOT NULL CHECK(report_sha256 ~ '^[0-9a-f]{64}$'),
 rule text NOT NULL CHECK(btrim(rule)<>'')
);
CREATE TABLE qualification_slices (
 run_pk bigint NOT NULL REFERENCES qualification_runs,
 model text NOT NULL CHECK(model IN ('v1','v2','v3','v4','v5')),
 model_revision text NOT NULL CHECK(model_revision ~ '^[0-9a-f]{16}$'),
 frozen boolean NOT NULL CHECK(frozen=(model<>'v5')),
 platform text NOT NULL CHECK(platform IN ('PrizePicks','Underdog','PrizePicks · Odds API threshold (secondary)')),
 sport text NOT NULL CHECK(sport IN ('NBA','NHL','NFL')),
 tier text NOT NULL CHECK(btrim(tier)<>''), market text NOT NULL CHECK(btrim(market)<>''),
 slates int NOT NULL CHECK(slates>=0), graded_rows int NOT NULL CHECK(graded_rows>=0),
 brier numeric CHECK(brier BETWEEN 0 AND 1),
 historical_brier numeric CHECK(historical_brier BETWEEN 0 AND 1),
 calibration_error numeric CHECK(calibration_error BETWEEN 0 AND 1),
 brier_diff_ci_high numeric CHECK(brier_diff_ci_high BETWEEN -1 AND 1),
 qualified boolean NOT NULL,
 -- CHECK accepts UNKNOWN; explicitly require all metrics for qualified=true.
 CHECK(NOT qualified OR (frozen AND slates>=10 AND graded_rows>=300
  AND brier IS NOT NULL AND historical_brier IS NOT NULL
  AND calibration_error IS NOT NULL AND brier_diff_ci_high IS NOT NULL
  AND brier_diff_ci_high<0 AND calibration_error<=0.05)),
 PRIMARY KEY(run_pk,model,model_revision,platform,sport,tier,market)
);

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['snapshot_documents','offers','predictions','grades','qualification_runs','qualification_slices'] LOOP
  EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION refuse_change()',t||'_immutable',t);
  EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION refuse_change()',t||'_no_truncate',t);
 END LOOP; END $$;

GRANT USAGE ON SCHEMA props TO pn_props_writer, pn_props_read;
GRANT INSERT, SELECT ON ALL TABLES IN SCHEMA props TO pn_props_writer;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA props TO pn_props_writer;
-- Restricted research readers only. No grant to pn_website_read.
GRANT SELECT ON qualification_runs, qualification_slices TO pn_props_read;
