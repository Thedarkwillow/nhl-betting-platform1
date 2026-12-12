-- Separate restricted archive intake. Apply to staging only after CI; no dashboard grants.
-- Source clocks and source map ordinals are preserved, not replaced by inferred series completion.
CREATE ROLE pn_esports_archive_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE SCHEMA esports_archive;
REVOKE ALL ON SCHEMA esports_archive FROM PUBLIC;
CREATE TABLE esports_archive.valorant_match_documents (
 source_match_id bigint PRIMARY KEY CHECK(source_match_id>0),
 archive_key text NOT NULL UNIQUE CHECK(archive_key ~ '^morning/esports-vlr-valorant-v1/matches/[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9]+-[0-9a-f]{16}\.json$'),
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 index_key text NOT NULL CHECK(index_key ~ '^morning/esports-vlr-valorant-v1/index/[0-9]+\.json$'),
 index_sha256 text NOT NULL CHECK(index_sha256 ~ '^[0-9a-f]{64}$'),
 response_sha256 text NOT NULL CHECK(response_sha256 ~ '^[0-9a-f]{64}$'),
 scheduled_at timestamptz NOT NULL CHECK(isfinite(scheduled_at)),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at) AND observed_at>scheduled_at),
 match_clock text NOT NULL CHECK(match_clock IN ('utc_from_eastern','utc_from_eastern_normalized')),
 map_count integer NOT NULL CHECK(map_count>0),
 player_map_count integer NOT NULL CHECK(player_map_count=map_count*10),
 document jsonb NOT NULL CHECK(jsonb_typeof(document)='object'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 CHECK(right(archive_key,21)=left(archive_sha256,16)||'.json'),
 CHECK(split_part(split_part(archive_key,'/',5),'-',1)=source_match_id::text)
);
CREATE FUNCTION esports_archive.refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'esports archive is insert-only'; END $$;
CREATE TRIGGER archive_immutable BEFORE UPDATE OR DELETE ON esports_archive.valorant_match_documents
 FOR EACH ROW EXECUTE FUNCTION esports_archive.refuse_change();
CREATE TRIGGER archive_no_truncate BEFORE TRUNCATE ON esports_archive.valorant_match_documents
 FOR EACH STATEMENT EXECUTE FUNCTION esports_archive.refuse_change();
GRANT USAGE ON SCHEMA esports_archive TO pn_esports_archive_writer;
GRANT SELECT, INSERT ON esports_archive.valorant_match_documents TO pn_esports_archive_writer;
