-- Restricted normalized Valorant statistics derived only from immutable rows in
-- esports_archive.valorant_match_documents (003). Apply after 001-004, staging first.
-- Identities are exact source IDs (source, game, source id); no names are invented and no fuzzy matching.
-- Every row carries source, observed_at, archive_sha256 and rights_label. No website or public grants.
CREATE ROLE pn_esports_stats_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE SCHEMA esports_stats;
REVOKE ALL ON SCHEMA esports_stats FROM PUBLIC;

CREATE TABLE esports_stats.source_teams (
 source text NOT NULL CHECK(source='vlr'),
 game text NOT NULL CHECK(game='valorant'),
 source_team_id bigint NOT NULL CHECK(source_team_id>0),
 first_observed_at timestamptz NOT NULL CHECK(isfinite(first_observed_at)),
 first_archive_sha256 text NOT NULL CHECK(first_archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(source,game,source_team_id)
);
CREATE TABLE esports_stats.source_players (
 source text NOT NULL CHECK(source='vlr'),
 game text NOT NULL CHECK(game='valorant'),
 source_player_id bigint NOT NULL CHECK(source_player_id>0),
 first_player_tag text NOT NULL CHECK(length(first_player_tag) BETWEEN 1 AND 64),
 first_observed_at timestamptz NOT NULL CHECK(isfinite(first_observed_at)),
 first_archive_sha256 text NOT NULL CHECK(first_archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(source,game,source_player_id)
);
CREATE TABLE esports_stats.matches (
 source text NOT NULL CHECK(source='vlr'),
 game text NOT NULL CHECK(game='valorant'),
 source_match_id bigint NOT NULL REFERENCES esports_archive.valorant_match_documents(source_match_id),
 source_event_id bigint CHECK(source_event_id>0),
 team1_source_id bigint NOT NULL, team2_source_id bigint NOT NULL,
 scheduled_at timestamptz NOT NULL CHECK(isfinite(scheduled_at)),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at) AND observed_at>scheduled_at),
 final_observed boolean NOT NULL CHECK(final_observed),
 map_count integer NOT NULL CHECK(map_count>0),
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(source,game,source_match_id),
 UNIQUE(source_match_id),
 CHECK(team1_source_id<>team2_source_id),
 FOREIGN KEY(source,game,team1_source_id) REFERENCES esports_stats.source_teams,
 FOREIGN KEY(source,game,team2_source_id) REFERENCES esports_stats.source_teams
);
CREATE TABLE esports_stats.match_maps (
 source text NOT NULL, game text NOT NULL,
 source_match_id bigint NOT NULL,
 map_number smallint NOT NULL CHECK(map_number>0),
 source_map_id bigint NOT NULL CHECK(source_map_id>0),
 map_name text NOT NULL CHECK(length(map_name) BETWEEN 1 AND 64),
 team1_score smallint NOT NULL CHECK(team1_score>=0),
 team2_score smallint NOT NULL CHECK(team2_score>=0),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(source,game,source_match_id,map_number),
 UNIQUE(source,game,source_map_id),
 FOREIGN KEY(source,game,source_match_id) REFERENCES esports_stats.matches
);
CREATE TABLE esports_stats.player_map_stats (
 source text NOT NULL, game text NOT NULL,
 source_match_id bigint NOT NULL,
 map_number smallint NOT NULL,
 source_player_id bigint NOT NULL,
 source_team_id bigint NOT NULL,
 player_tag text NOT NULL CHECK(length(player_tag) BETWEEN 1 AND 64),
 agent text NOT NULL CHECK(length(agent) BETWEEN 1 AND 64),
 kills integer NOT NULL CHECK(kills>=0),
 deaths integer NOT NULL CHECK(deaths>=0),
 assists integer NOT NULL CHECK(assists>=0),
 average_combat_score numeric CHECK(average_combat_score>=0),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(source,game,source_match_id,map_number,source_player_id),
 FOREIGN KEY(source,game,source_match_id,map_number) REFERENCES esports_stats.match_maps,
 FOREIGN KEY(source,game,source_player_id) REFERENCES esports_stats.source_players,
 FOREIGN KEY(source,game,source_team_id) REFERENCES esports_stats.source_teams
);
CREATE INDEX ON esports_stats.player_map_stats(source,game,source_player_id,observed_at);

-- Normalized rows are immutable once written.
CREATE FUNCTION esports_stats.refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'esports stats are insert-only'; END $$;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['source_teams','source_players','matches','match_maps','player_map_stats'] LOOP
  EXECUTE format('CREATE TRIGGER stats_immutable BEFORE UPDATE OR DELETE ON esports_stats.%I FOR EACH ROW EXECUTE FUNCTION esports_stats.refuse_change()', t);
  EXECUTE format('CREATE TRIGGER stats_no_truncate BEFORE TRUNCATE ON esports_stats.%I FOR EACH STATEMENT EXECUTE FUNCTION esports_stats.refuse_change()', t);
 END LOOP;
END $$;

-- Bounded loader (1-100 archive documents not yet normalized, ascending source_match_id).
-- Runs with the caller's privileges; any guard failure aborts the whole batch.
CREATE FUNCTION esports_stats.load_valorant_from_archive(p_limit integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE
 d record; n_docs int := 0; n_maps int := 0; n_pm int := 0; n_teams int := 0; n_players int := 0; k int;
BEGIN
 IF p_limit IS NULL OR p_limit<1 OR p_limit>100 THEN RAISE EXCEPTION 'batch limit must be 1-100'; END IF;
 FOR d IN
  SELECT a.source_match_id, a.observed_at, a.scheduled_at, a.archive_sha256, a.map_count, a.player_map_count, a.document doc
  FROM esports_archive.valorant_match_documents a
  WHERE NOT EXISTS (SELECT 1 FROM esports_stats.matches m WHERE m.source_match_id=a.source_match_id)
  ORDER BY a.source_match_id LIMIT p_limit
 LOOP
  IF d.doc->>'kind' IS DISTINCT FROM 'restricted_normalized_vlr_match_v1'
     OR (d.doc->>'sourceMatchId')::bigint IS DISTINCT FROM d.source_match_id
     OR d.doc->'finalObserved' IS DISTINCT FROM 'true'::jsonb
     OR jsonb_array_length(d.doc->'maps')<>d.map_count
     OR jsonb_array_length(d.doc->'players')<>d.player_map_count THEN
   RAISE EXCEPTION 'archive document failed normalization guard';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(d.doc->'maps') x
             WHERE x->'team1Id'<>d.doc->'team1Id' OR x->'team2Id'<>d.doc->'team2Id')
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(d.doc->'players') x
             WHERE x->'sourceTeamId' NOT IN (d.doc->'team1Id', d.doc->'team2Id')) THEN
   RAISE EXCEPTION 'archive document team identity mismatch';
  END IF;
  INSERT INTO esports_stats.source_teams(source,game,source_team_id,first_observed_at,first_archive_sha256,rights_label)
   SELECT 'vlr','valorant',t,d.observed_at,d.archive_sha256,'restricted_archive_research'
   FROM (VALUES ((d.doc->>'team1Id')::bigint),((d.doc->>'team2Id')::bigint)) v(t)
   ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS k = ROW_COUNT; n_teams := n_teams+k;
  INSERT INTO esports_stats.source_players(source,game,source_player_id,first_player_tag,first_observed_at,first_archive_sha256,rights_label)
   SELECT DISTINCT ON ((x->>'sourcePlayerId')::bigint) 'vlr','valorant',(x->>'sourcePlayerId')::bigint,x->>'playerTag',
          d.observed_at,d.archive_sha256,'restricted_archive_research'
   FROM jsonb_array_elements(d.doc->'players') x ORDER BY (x->>'sourcePlayerId')::bigint
   ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS k = ROW_COUNT; n_players := n_players+k;
  INSERT INTO esports_stats.matches(source,game,source_match_id,source_event_id,team1_source_id,team2_source_id,
                                    scheduled_at,observed_at,final_observed,map_count,archive_sha256,rights_label)
   VALUES ('vlr','valorant',d.source_match_id,(d.doc->>'sourceEventId')::bigint,(d.doc->>'team1Id')::bigint,
           (d.doc->>'team2Id')::bigint,d.scheduled_at,d.observed_at,true,d.map_count,d.archive_sha256,'restricted_archive_research');
  INSERT INTO esports_stats.match_maps(source,game,source_match_id,map_number,source_map_id,map_name,team1_score,team2_score,
                                       observed_at,archive_sha256,rights_label)
   SELECT 'vlr','valorant',d.source_match_id,(x->>'archiveGameNum')::smallint,(x->>'sourceMapId')::bigint,x->>'map',
          (x->>'team1Score')::smallint,(x->>'team2Score')::smallint,d.observed_at,d.archive_sha256,'restricted_archive_research'
   FROM jsonb_array_elements(d.doc->'maps') x;
  GET DIAGNOSTICS k = ROW_COUNT; n_maps := n_maps+k;
  INSERT INTO esports_stats.player_map_stats(source,game,source_match_id,map_number,source_player_id,source_team_id,player_tag,agent,
                                             kills,deaths,assists,average_combat_score,observed_at,archive_sha256,rights_label)
   SELECT 'vlr','valorant',d.source_match_id,(x->>'archiveGameNum')::smallint,(x->>'sourcePlayerId')::bigint,
          (x->>'sourceTeamId')::bigint,x->>'playerTag',x->>'agent',(x->>'kills')::int,(x->>'deaths')::int,(x->>'assists')::int,
          (x->>'acs')::numeric,d.observed_at,d.archive_sha256,'restricted_archive_research'
   FROM jsonb_array_elements(d.doc->'players') x;
  GET DIAGNOSTICS k = ROW_COUNT; n_pm := n_pm+k;
  IF (SELECT count(*) FROM esports_stats.match_maps WHERE source_match_id=d.source_match_id)<>d.map_count
     OR (SELECT count(*) FROM esports_stats.player_map_stats WHERE source_match_id=d.source_match_id)<>d.player_map_count THEN
   RAISE EXCEPTION 'normalized readback count mismatch';
  END IF;
  n_docs := n_docs+1;
 END LOOP;
 RETURN jsonb_build_object('documents',n_docs,'maps',n_maps,'player_maps',n_pm,'new_teams',n_teams,'new_players',n_players,
  'remaining',(SELECT count(*) FROM esports_archive.valorant_match_documents a
               WHERE NOT EXISTS (SELECT 1 FROM esports_stats.matches m WHERE m.source_match_id=a.source_match_id)));
END $$;
REVOKE ALL ON FUNCTION esports_stats.load_valorant_from_archive(integer) FROM PUBLIC;

GRANT USAGE ON SCHEMA esports_archive TO pn_esports_stats_writer;
GRANT SELECT ON esports_archive.valorant_match_documents TO pn_esports_stats_writer;
GRANT USAGE ON SCHEMA esports_stats TO pn_esports_stats_writer;
GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA esports_stats TO pn_esports_stats_writer;
GRANT EXECUTE ON FUNCTION esports_stats.load_valorant_from_archive(integer) TO pn_esports_stats_writer;
