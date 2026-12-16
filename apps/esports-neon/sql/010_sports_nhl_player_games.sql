-- Normalized NHL skater and goalie game statistics (NEON-PLAYER-STATS, NHL family). Apply after 001-009, staging first.
-- Source: the existing in-repo archive research/pickfinder-public-identity-v1/nhl-final-stat-facts/<sha256>.json written by
-- scripts/pickfinder-public-identity.cjs (claude-models) from the official NHL gamecenter box score (api-web.nhle.com).
-- Despite the folder name, no PickFinder data is involved. Raw files stay in the archive; Neon holds structured rows.
-- Identities are exact NHL game and player IDs; names are not stored and nothing is fuzzy-matched. Only regular-season
-- finals observed at least 72 hours after the start are loaded, so later stat corrections are compared against, never
-- silently replaced. Official goal credit can exceed shots on goal (deflections), so no goals<=shots guard. The archive has no power-play time, penalty minutes or plus/minus, so none is stored or derived.
-- Every row carries source, observed_at, the provider response digest, archive_sha256 and rights_label. Insert-only.
-- No website or public grants.
CREATE TABLE sports_stats.nhl_games (
 sport text NOT NULL DEFAULT 'NHL' CHECK(sport='NHL'),
 game_id text PRIMARY KEY CHECK(game_id ~ '^20[0-9]{2}02[0-9]{4}$'),
 season smallint NOT NULL CHECK(season BETWEEN 2000 AND 2100),
 game_type text NOT NULL CHECK(game_type='REG'),
 away_team text NOT NULL CHECK(away_team ~ '^[A-Z]{3}$'),
 home_team text NOT NULL CHECK(home_team ~ '^[A-Z]{3}$'),
 start_at timestamptz NOT NULL CHECK(isfinite(start_at)),
 final_observed boolean NOT NULL CHECK(final_observed),
 player_rows integer NOT NULL CHECK(player_rows>0),
 source text NOT NULL CHECK(source='api-web.nhle.com gamecenter boxscore'),
 source_response_sha256 text NOT NULL CHECK(source_response_sha256 ~ '^[0-9a-f]{64}$'),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 archive_key text NOT NULL,
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 CHECK(away_team<>home_team),
 CHECK(substr(game_id,1,4)::smallint=season),
 CHECK(observed_at>=start_at+interval '72 hours'),
 CHECK(archive_key='research/pickfinder-public-identity-v1/nhl-final-stat-facts/'||archive_sha256||'.json')
);
CREATE TABLE sports_stats.nhl_team_games (
 game_id text NOT NULL REFERENCES sports_stats.nhl_games(game_id),
 team text NOT NULL CHECK(team ~ '^[A-Z]{3}$'),
 is_home boolean NOT NULL,
 skater_rows integer NOT NULL CHECK(skater_rows>0),
 goalie_rows integer NOT NULL CHECK(goalie_rows BETWEEN 1 AND 3),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(game_id,team),
 UNIQUE(game_id,is_home)
);
CREATE TABLE sports_stats.nhl_skater_games (
 game_id text NOT NULL,
 player_id text NOT NULL CHECK(player_id ~ '^[0-9]{7}$'),
 team text NOT NULL,
 opponent text NOT NULL,
 listed_position text CHECK(listed_position IS NULL OR listed_position IN ('C','L','R','D')),
 toi_seconds integer NOT NULL CHECK(toi_seconds BETWEEN 0 AND 7200),
 goals smallint NOT NULL CHECK(goals>=0),
 assists smallint NOT NULL CHECK(assists>=0),
 points smallint NOT NULL,
 shots_on_goal smallint NOT NULL CHECK(shots_on_goal>=0),
 hits smallint NOT NULL CHECK(hits>=0),
 blocked_shots smallint NOT NULL CHECK(blocked_shots>=0),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(game_id,player_id),
 FOREIGN KEY(game_id,team) REFERENCES sports_stats.nhl_team_games(game_id,team),
 FOREIGN KEY(game_id,opponent) REFERENCES sports_stats.nhl_team_games(game_id,team),
 CHECK(team<>opponent),
 CHECK(points=goals+assists)
);
CREATE TABLE sports_stats.nhl_goalie_games (
 game_id text NOT NULL,
 player_id text NOT NULL CHECK(player_id ~ '^[0-9]{7}$'),
 team text NOT NULL,
 opponent text NOT NULL,
 toi_seconds integer NOT NULL CHECK(toi_seconds BETWEEN 0 AND 7200),
 saves smallint NOT NULL CHECK(saves>=0),
 goals_against smallint NOT NULL CHECK(goals_against>=0),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(game_id,player_id),
 FOREIGN KEY(game_id,team) REFERENCES sports_stats.nhl_team_games(game_id,team),
 FOREIGN KEY(game_id,opponent) REFERENCES sports_stats.nhl_team_games(game_id,team),
 CHECK(team<>opponent)
);
CREATE INDEX nhl_skater_games_player ON sports_stats.nhl_skater_games(player_id,game_id);
CREATE INDEX nhl_goalie_games_player ON sports_stats.nhl_goalie_games(player_id,game_id);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['nhl_games','nhl_team_games','nhl_skater_games','nhl_goalie_games'] LOOP
  EXECUTE format('CREATE TRIGGER stats_immutable BEFORE UPDATE OR DELETE ON sports_stats.%I FOR EACH ROW EXECUTE FUNCTION sports_stats.refuse_change()', t);
  EXECUTE format('CREATE TRIGGER stats_no_truncate BEFORE TRUNCATE ON sports_stats.%I FOR EACH STATEMENT EXECUTE FUNCTION sports_stats.refuse_change()', t);
 END LOOP;
END $$;

GRANT SELECT, INSERT ON sports_stats.nhl_games, sports_stats.nhl_team_games, sports_stats.nhl_skater_games,
 sports_stats.nhl_goalie_games TO pn_sports_stats_writer;
