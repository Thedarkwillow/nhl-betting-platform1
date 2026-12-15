-- Restricted normalized NBA player game statistics (NEON-PLAYER-STATS, NBA family). Apply after 001-005, staging first.
-- Source: existing restricted archive morning/nba-official-boxscore/v1/<gameId>.json written by
-- scripts/collect-nba-official-boxscores.cjs (claude-models). Raw files stay in archive storage; Neon holds structured rows.
-- Identities are exact league IDs (gameId, teamId, personId); no names are stored or invented and nothing is fuzzy-matched.
-- teams[0] is the away team and teams[1] the home team (collector v1 order). position_label is the league-published
-- label for that game only (starters); it is never a player's current position. seconds_played is the archived
-- minutes field converted by the collector to seconds. Three-pointers made are not archived and are not derived.
-- Every row carries source, observed_at, archive_sha256 and rights_label. Insert-only. No website or public grants.
CREATE ROLE pn_sports_stats_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE SCHEMA sports_stats;
REVOKE ALL ON SCHEMA sports_stats FROM PUBLIC;

CREATE TABLE sports_stats.nba_games (
 sport text NOT NULL DEFAULT 'NBA' CHECK(sport='NBA'),
 game_id text PRIMARY KEY CHECK(game_id ~ '^002[0-9]{7}$'),
 game_time_utc timestamptz CHECK(game_time_utc IS NULL OR isfinite(game_time_utc)),
 away_team_id bigint NOT NULL CHECK(away_team_id>0),
 home_team_id bigint NOT NULL CHECK(home_team_id>0),
 final_observed boolean NOT NULL CHECK(final_observed),
 player_rows integer NOT NULL CHECK(player_rows>0),
 source text NOT NULL CHECK(source='cdn.nba.com liveData boxscore'),
 source_digest text NOT NULL CHECK(source_digest ~ '^[0-9a-f]{64}$'),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at) AND (game_time_utc IS NULL OR observed_at>game_time_utc)),
 archive_key text NOT NULL UNIQUE,
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 CHECK(away_team_id<>home_team_id),
 CHECK(archive_key='morning/nba-official-boxscore/v1/'||game_id||'.json')
);
CREATE TABLE sports_stats.nba_team_games (
 game_id text NOT NULL REFERENCES sports_stats.nba_games(game_id),
 team_id bigint NOT NULL CHECK(team_id>0),
 is_home boolean NOT NULL,
 fga smallint CHECK(fga>=0), fta smallint CHECK(fta>=0), tov smallint CHECK(tov>=0), pts smallint CHECK(pts>=0),
 reconciled_fga boolean NOT NULL, reconciled_fta boolean NOT NULL, reconciled_pts boolean NOT NULL, reconciled_tov boolean,
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(game_id,team_id),
 UNIQUE(game_id,is_home)
);
CREATE TABLE sports_stats.nba_player_games (
 game_id text NOT NULL,
 team_id bigint NOT NULL,
 person_id bigint NOT NULL CHECK(person_id>0),
 played boolean NOT NULL,
 starter boolean NOT NULL,
 position_label text CHECK(position_label IS NULL OR length(position_label) BETWEEN 1 AND 8),
 seconds_played numeric(6,1) CHECK(seconds_played>=0 AND seconds_played<=4800),
 fga smallint CHECK(fga>=0), fgm smallint CHECK(fgm>=0),
 fta smallint CHECK(fta>=0), ftm smallint CHECK(ftm>=0),
 tpa smallint CHECK(tpa>=0), tov smallint CHECK(tov>=0),
 pts smallint CHECK(pts>=0), reb smallint CHECK(reb>=0), ast smallint CHECK(ast>=0),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(game_id,person_id),
 FOREIGN KEY(game_id,team_id) REFERENCES sports_stats.nba_team_games(game_id,team_id),
 CHECK(fgm IS NULL OR fga IS NULL OR fgm<=fga),
 CHECK(ftm IS NULL OR fta IS NULL OR ftm<=fta),
 CHECK(tpa IS NULL OR fga IS NULL OR tpa<=fga)
);
CREATE INDEX nba_player_games_person ON sports_stats.nba_player_games(person_id,game_id);

CREATE FUNCTION sports_stats.refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'sports_stats is insert-only'; END $$;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['nba_games','nba_team_games','nba_player_games'] LOOP
  EXECUTE format('CREATE TRIGGER stats_immutable BEFORE UPDATE OR DELETE ON sports_stats.%I FOR EACH ROW EXECUTE FUNCTION sports_stats.refuse_change()', t);
  EXECUTE format('CREATE TRIGGER stats_no_truncate BEFORE TRUNCATE ON sports_stats.%I FOR EACH STATEMENT EXECUTE FUNCTION sports_stats.refuse_change()', t);
 END LOOP;
END $$;

GRANT USAGE ON SCHEMA sports_stats TO pn_sports_stats_writer;
GRANT SELECT, INSERT ON sports_stats.nba_games, sports_stats.nba_team_games, sports_stats.nba_player_games TO pn_sports_stats_writer;
