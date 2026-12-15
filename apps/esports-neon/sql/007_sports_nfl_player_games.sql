-- Normalized NFL player game statistics (NEON-PLAYER-STATS, NFL family). Apply after 001-006, staging first.
-- Source: the existing attributed archive research/pickfinder-public-nfl-v1/season/<sha256>.json written by
-- scripts/public-nfl-native-history.py (nflverse-data via nflreadpy, CC BY 4.0, regular season only). Raw files stay in
-- the archive; Neon holds structured rows. Identities are exact nflverse game IDs and GSIS player IDs; names are not
-- stored and nothing is fuzzy-matched. Team codes are the archive's normalized abbreviations; game_id keeps the
-- source's own code (for example LA), so team codes are never parsed out of game_id. Only completed games observed at
-- least 72 hours after kickoff are loaded, so late stat corrections are compared against, never silently replaced.
-- Every row carries source, observed_at, archive_sha256 and rights_label. Insert-only. No website or public grants.
CREATE TABLE sports_stats.nfl_games (
 sport text NOT NULL DEFAULT 'NFL' CHECK(sport='NFL'),
 game_id text PRIMARY KEY CHECK(game_id ~ '^20[0-9]{2}_[0-9]{2}_[A-Z]{2,3}_[A-Z]{2,3}$'),
 season smallint NOT NULL CHECK(season BETWEEN 2000 AND 2100),
 week smallint NOT NULL CHECK(week BETWEEN 1 AND 23),
 season_type text NOT NULL CHECK(season_type='REG'),
 away_team text NOT NULL CHECK(away_team ~ '^[A-Z]{2,3}$'),
 home_team text NOT NULL CHECK(home_team ~ '^[A-Z]{2,3}$'),
 start_at timestamptz NOT NULL CHECK(isfinite(start_at)),
 espn_event_id text CHECK(espn_event_id IS NULL OR espn_event_id ~ '^[0-9]{1,12}$'),
 completed_score_observed boolean NOT NULL CHECK(completed_score_observed),
 player_rows integer NOT NULL CHECK(player_rows>0),
 source text NOT NULL CHECK(source='nflverse-data via nflreadpy'),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 archive_key text NOT NULL,
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='cc_by_4_0_nflverse_attributed'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 CHECK(away_team<>home_team),
 CHECK(substr(game_id,1,4)::smallint=season AND substr(game_id,6,2)::smallint=week),
 CHECK(observed_at>=start_at+interval '72 hours'),
 CHECK(archive_key='research/pickfinder-public-nfl-v1/season/'||archive_sha256||'.json')
);
CREATE TABLE sports_stats.nfl_team_games (
 game_id text NOT NULL REFERENCES sports_stats.nfl_games(game_id),
 team text NOT NULL CHECK(team ~ '^[A-Z]{2,3}$'),
 is_home boolean NOT NULL,
 player_rows integer NOT NULL CHECK(player_rows>0),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='cc_by_4_0_nflverse_attributed'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(game_id,team),
 UNIQUE(game_id,is_home)
);
CREATE TABLE sports_stats.nfl_player_games (
 game_id text NOT NULL,
 gsis_id text NOT NULL CHECK(gsis_id ~ '^[0-9]{2}-[0-9]{7}$'),
 team text NOT NULL,
 opponent text NOT NULL,
 completions smallint NOT NULL CHECK(completions>=0),
 attempts smallint NOT NULL CHECK(attempts>=0),
 passing_yards smallint NOT NULL,
 passing_tds smallint NOT NULL CHECK(passing_tds>=0),
 passing_interceptions smallint NOT NULL CHECK(passing_interceptions>=0),
 carries smallint NOT NULL CHECK(carries>=0),
 rushing_yards smallint NOT NULL,
 rushing_tds smallint NOT NULL CHECK(rushing_tds>=0),
 receptions smallint NOT NULL CHECK(receptions>=0),
 targets smallint NOT NULL CHECK(targets>=0),
 receiving_yards smallint NOT NULL,
 receiving_tds smallint NOT NULL CHECK(receiving_tds>=0),
 fg_made smallint NOT NULL CHECK(fg_made>=0),
 fg_att smallint NOT NULL CHECK(fg_att>=0),
 pat_made smallint NOT NULL CHECK(pat_made>=0),
 pat_att smallint NOT NULL CHECK(pat_att>=0),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='cc_by_4_0_nflverse_attributed'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(game_id,gsis_id),
 FOREIGN KEY(game_id,team) REFERENCES sports_stats.nfl_team_games(game_id,team),
 FOREIGN KEY(game_id,opponent) REFERENCES sports_stats.nfl_team_games(game_id,team),
 CHECK(team<>opponent),
 CHECK(completions<=attempts AND fg_made<=fg_att AND pat_made<=pat_att)
);
CREATE INDEX nfl_player_games_player ON sports_stats.nfl_player_games(gsis_id,game_id);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['nfl_games','nfl_team_games','nfl_player_games'] LOOP
  EXECUTE format('CREATE TRIGGER stats_immutable BEFORE UPDATE OR DELETE ON sports_stats.%I FOR EACH ROW EXECUTE FUNCTION sports_stats.refuse_change()', t);
  EXECUTE format('CREATE TRIGGER stats_no_truncate BEFORE TRUNCATE ON sports_stats.%I FOR EACH STATEMENT EXECUTE FUNCTION sports_stats.refuse_change()', t);
 END LOOP;
END $$;

GRANT SELECT, INSERT ON sports_stats.nfl_games, sports_stats.nfl_team_games, sports_stats.nfl_player_games TO pn_sports_stats_writer;
